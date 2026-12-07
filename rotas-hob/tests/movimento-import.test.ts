// Movimento pelo painel, no Postgres de verdade: conferir, aplicar (upsert), reenvio, LGPD, retenção,
// arquivar bloqueado, ficha. Só roda com TEST_DATABASE_URL. Dados fictícios.
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyBatch, archiveBatch, createBatch, discardBatch, getBatch } from '@/lib/import/batches';
import { eraseProducer } from '@/lib/import/erase';
import { parseBaseDados } from '@/lib/import/base-dados';
import { createMovimentoBatch } from '@/lib/import/movimento';
import { PostgresData } from '@/lib/data/postgres';
import { attendanceSummary, ficha } from '@/lib/bot/format';
import { buildXlsm, row, serial } from './movimento-xlsx';

const url = process.env.TEST_DATABASE_URL;
const NOW = new Date();
const daysAgo = (d: number, h = 8) => {
  const t = new Date(NOW.getTime() - 3 * 3_600_000 - d * 86_400_000);
  t.setUTCHours(h, 10, 0, 0);
  return t.toISOString().slice(0, 19);
};
const sheet = (rows: ReturnType<typeof row>[]) => parseBaseDados(buildXlsm(rows)).records;

const A = '9000010001';
const B = '9000010002';
const rowsV1 = () => [
  row({ 'N° Atendimento': 222000001, 'Cod Produtor': A, 'Data Coleta': serial(daysAgo(1)), 'Volume 1': 600, 'Volume 2': 400 }),
  row({ 'N° Atendimento': 222000002, 'Cod Produtor': A, 'Data Coleta': serial(daysAgo(2)), 'Volume 1': 500, 'Volume 2': 0 }),
  row({ 'N° Atendimento': 222000003, 'Cod Produtor': A, Tipo: 'NC', 'Justificativa NC': 'Produtor ausente', 'Data Coleta': serial(daysAgo(3)) }),
  row({ 'N° Atendimento': 222000004, 'Cod Produtor': B, 'Data Coleta': serial(daysAgo(1)), 'Volume 1': 300, 'Volume 2': 0 }),
  row({ 'N° Atendimento': 222000005, 'Cod Produtor': '1992', 'Data Coleta': serial(daysAgo(1)), 'Volume 1': 900, 'Volume 2': 0 }),
  row({ 'N° Atendimento': 222000006, 'Cod Produtor': A, 'Data Coleta': serial(daysAgo(200)) }), // além da retenção
  row({ 'N° Atendimento': 222000007, 'Cod Produtor': '9000010003', Centro: '5010', 'Data Coleta': serial(daysAgo(1)) }), // outro centro
  row({ 'N° Atendimento': 222000008, 'Cod Produtor': A, Tipo: 'PC', 'Justificativa PC': 'Tanque cheio', 'Data Coleta': serial(daysAgo(10)) }),
];

describe.skipIf(!url)('importação do movimento (Postgres)', () => {
  let sql: postgres.Sql;
  const one = async <T = any>(q: Promise<T[]>) => (await q)[0]!;
  const input = (name: string, rows: ReturnType<typeof row>[]) => ({ filename: name, records: sheet(rows), uploadedBy: null as string | null, now: NOW });
  let id: string;

  beforeAll(async () => {
    if (!/test/i.test(new URL(url!).pathname)) throw new Error('banco de teste precisa ter "test" no nome');
    sql = postgres(url!, { max: 3, prepare: false, onnotice: () => {} });
    await sql`truncate import_batches, movimento_atendimentos, producers, routes, support_points, regions, subregions, supervisors, app_users, audit_log, producer_erasures cascade`;
  });
  afterAll(async () => { await sql.end(); });

  it('confere: números do resumo, o que fica de fora e nada gravado ainda', async () => {
    ({ id } = await createMovimentoBatch(sql, input('base.xlsm', rowsV1())));
    const b = (await getBatch(sql, id))!;
    expect(b.kind).toBe('movimento');
    expect(b.status).toBe('conferido');
    expect(b.summary).toMatchObject({ registros: 6, coletas: 4, preColetas: 1, naoColetas: 1, litros: 2700, novos: 6, atualizados: 0, produtores: 2 });
    const codes = (await sql`select code from import_issues where batch_id = ${id}`).map((r) => r.code);
    expect(codes).toEqual(expect.arrayContaining(['OUTRO_CENTRO', 'ANTIGO', 'COLETA_AGREGADA', 'SEM_CADASTRO']));
    expect((await one(sql`select count(*)::int as n from movimento_atendimentos`)).n).toBe(0);
  });

  it('o arquivo guardado só tem os campos permitidos (sem nome, observação, motorista)', async () => {
    const f = await one(sql`select content from import_files where batch_id = ${id}`);
    const { gunzipSync } = await import('node:zlib');
    const text = gunzipSync(f.content).toString('utf8');
    for (const s of ['MOTORISTA EXEMPLO', 'PRODUTOR EXEMPLO', 'texto livre', 'Transportador']) expect(text).not.toContain(s);
  });

  it('o mesmo envio não é conferido duas vezes', async () => {
    await expect(createMovimentoBatch(sql, input('base.xlsm', rowsV1()))).rejects.toMatchObject({ code: 'duplicado' });
  });

  it('aplica: grava por atendimento, apaga o arquivo guardado e audita', async () => {
    const res = await applyBatch(sql, id, null);
    expect(res).toMatchObject({ registros: 6, novos: 6, atualizados: 0 });
    expect((await one(sql`select count(*)::int as n from movimento_atendimentos`)).n).toBe(6);
    const c = await one(sql`select liters, type, to_char(started_at, 'HH24:MI') as h, batch_id from movimento_atendimentos where id = '222000001'`);
    expect(Number(c.liters)).toBe(1000);
    expect(c.h).toBe('08:10');
    expect(c.batch_id).toBe(id);
    expect((await one(sql`select count(*)::int as n from import_files where batch_id = ${id}`)).n).toBe(0);
    expect((await one(sql`select count(*)::int as n from audit_log where action = 'importacao.aplicar' and entity_id = ${id}`)).n).toBe(1);
    await expect(applyBatch(sql, id, null)).rejects.toMatchObject({ code: 'estado' });
  });

  it('reenviar um período maior atualiza o que já existe e acrescenta o novo', async () => {
    const rows = [
      ...rowsV1().slice(0, 4),
      row({ 'N° Atendimento': 222000001, 'Cod Produtor': A, 'Data Coleta': serial(daysAgo(1)), 'Volume 1': 700, 'Volume 2': 400 }), // corrigido
      row({ 'N° Atendimento': 222000009, 'Cod Produtor': A, 'Data Coleta': serial(daysAgo(0, 5)), 'Volume 1': 200, 'Volume 2': 0 }),
    ];
    const { id: id2 } = await createMovimentoBatch(sql, input('base2.xlsm', rows));
    expect((await getBatch(sql, id2))!.summary).toMatchObject({ registros: 5, novos: 1, atualizados: 4 });
    await applyBatch(sql, id2, null);
    expect((await one(sql`select count(*)::int as n from movimento_atendimentos`)).n).toBe(7);
    expect(Number((await one(sql`select liters from movimento_atendimentos where id = '222000001'`)).liters)).toBe(1100);
  });

  it('a ficha mostra a janela de 30 dias, só deste produtor, com litros e motivo', async () => {
    const data = new PostgresData(sql);
    const a = (await data.producerAttendance(A))!;
    expect(a.days).toBe(30);
    expect(a.coletas).toBe(3); // 1, 2 e 9
    expect(a.preColetas).toBe(1); // a de 10 dias atrás, do primeiro envio
    expect(a.litros).toBe(1100 + 500 + 200);
    expect(a.naoColetas).toBe(1);
    expect(a.items[0]!.at.slice(0, 10) >= a.items[1]!.at.slice(0, 10)).toBe(true);
    expect(a.items.some((i) => i.reason === 'Produtor ausente')).toBe(true);
    expect(await data.producerAttendance('9999999999')).toBeNull();
    expect(await data.producerAttendance('x; drop table')).toBeNull();
    const text = attendanceSummary(a);
    expect(text.head).toContain('Últimos 30 dias');
    expect(text.until).toMatch(/^dados até \d{2}\/\d{2}$/);
  });

  it('bot: a ficha ganha o bloco Movimento, escapado', async () => {
    const data = new PostgresData(sql);
    const a = (await data.producerAttendance(A))!;
    const p = { id: 'x', code: A, name: 'PRODUTOR EXEMPLO UM', locations: [], active: true } as never;
    const t = ficha(p, Date.now(), undefined, undefined, { ...a, items: [{ ...a.items[0]!, reason: '<b>x</b>' }] });
    expect(t).toContain('<b>Movimento</b>');
    expect(t).toContain('&lt;b&gt;x&lt;/b&gt;');
  });

  it('arquivar movimento é recusado com explicação; descartar só antes de aplicar', async () => {
    await expect(archiveBatch(sql, id, null)).rejects.toMatchObject({ code: 'tipo' });
    await expect(discardBatch(sql, id, null)).rejects.toMatchObject({ code: 'estado' });
  });

  it('produtor apagado a pedido: o movimento dele some e o reenvio o pula', async () => {
    const [prod] = await sql`insert into producers (code, name) values (${A}, 'PRODUTOR EXEMPLO UM') returning id`;
    await eraseProducer(sql, prod!.id, null, A);
    expect((await one(sql`select count(*)::int as n from movimento_atendimentos where producer_code = ${A}`)).n).toBe(0);
    expect((await one(sql`select count(*)::int as n from movimento_atendimentos where producer_code = ${B}`)).n).toBe(1);
    const { id: id3 } = await createMovimentoBatch(sql, input('base3.xlsm', [...rowsV1().slice(0, 4), row({ 'N° Atendimento': 222000010, 'Cod Produtor': B, 'Data Coleta': serial(daysAgo(0, 4)) })]));
    const s = (await getBatch(sql, id3))!;
    expect(s.summary).toMatchObject({ registros: 2 });
    expect(s.issueList.some((i) => i.code === 'APAGADO_LGPD')).toBe(true);
    await applyBatch(sql, id3, null);
    expect((await one(sql`select count(*)::int as n from movimento_atendimentos where producer_code = ${A}`)).n).toBe(0);
  });

  it('apagado entre a conferência e a aplicação também é pulado', async () => {
    await sql`truncate producer_erasures`;
    const { id: id4 } = await createMovimentoBatch(sql, input('base4.xlsm', [row({ 'N° Atendimento': 222000020, 'Cod Produtor': '9000010077', 'Data Coleta': serial(daysAgo(0, 3)) }), row({ 'N° Atendimento': 222000021, 'Cod Produtor': '9000010078', 'Data Coleta': serial(daysAgo(0, 3)) })]));
    await sql`insert into producer_erasures (code) values ('9000010077')`;
    expect(await applyBatch(sql, id4, null)).toMatchObject({ registros: 1, pulados: 1 });
    expect((await one(sql`select count(*)::int as n from movimento_atendimentos where producer_code = '9000010077'`)).n).toBe(0);
  });

  it('limpeza diária apaga movimento com mais de 120 dias e conta', async () => {
    await sql`insert into movimento_atendimentos (id, producer_code, type, started_at) values ('333000001', ${B}, 'coleta', now() - interval '130 days')`;
    const r = await new PostgresData(sql).cleanup();
    expect(r.movimento).toBe(1);
    expect((await one(sql`select count(*)::int as n from movimento_atendimentos where id = '333000001'`)).n).toBe(0);
  });

  it('o envio é só para administrador e a tabela não tem política para o papel anon (RLS)', async () => {
    const [t] = await sql`select relrowsecurity as rls from pg_class where relname = 'movimento_atendimentos'`;
    expect(t!.rls).toBe(true);
    expect((await one(sql`select count(*)::int as n from pg_policies where tablename = 'movimento_atendimentos'`)).n).toBe(0);
  });

  it('createBatch (rota genérica) não aceita xlsm: o movimento só entra pela rota própria', async () => {
    await expect(createBatch(sql, { filename: 'base.xlsm', kmls: [], raw: buildXlsm([row({})]), uploadedBy: null })).rejects.toBeTruthy();
  });
});
