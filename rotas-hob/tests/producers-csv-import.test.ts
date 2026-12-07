// CSV de produtores pelo painel, no Postgres de verdade: conferir, o que fica guardado, aplicar,
// inativos, arquivar/restaurar. Só roda com TEST_DATABASE_URL.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyBatch, archiveBatch, createBatch, getBatch, restoreBatch } from '@/lib/import/batches';
import { unpackUpload } from '@/lib/import/upload';

const url = process.env.TEST_DATABASE_URL;
const bytes = new Uint8Array(readFileSync(join(__dirname, 'fixtures', 'producers-csv', 'cadastro_exemplo.csv')));
const upload = (name: string, raw: Uint8Array) => {
  const u = unpackUpload(name, raw);
  return { filename: name, kmls: u.kmls, raw: u.raw, ...(u.csv !== undefined ? { csv: u.csv } : {}), uploadedBy: null as string | null, dataAsOf: new Date('2026-12-06T15:00:00Z') };
};

describe.skipIf(!url)('importação do CSV de produtores (Postgres)', () => {
  let sql: postgres.Sql;
  const one = async <T = any>(q: Promise<T[]>) => (await q)[0]!;
  let id: string;

  beforeAll(async () => {
    if (!/test/i.test(new URL(url!).pathname)) throw new Error('banco de teste precisa ter "test" no nome');
    sql = postgres(url!, { max: 3, prepare: false, onnotice: () => {} });
    await sql`truncate import_batches, producers, routes, support_points, regions, subregions, supervisors, app_users, audit_log, producer_erasures cascade`;
  });
  afterAll(async () => { await sql.end(); });

  it('confere: resumo, avisos e nada vigente muda', async () => {
    ({ id } = await createBatch(sql, upload('cadastro.csv', bytes)));
    const b = (await getBatch(sql, id))!;
    expect(b.kind).toBe('produtores');
    expect(b.status).toBe('conferido');
    expect(b.summary).toMatchObject({ produtores: 5, novos: 5, inativos: 1, coordenadasNovas: 5, coordenadasInvalidas: 1 });
    const codes = (await sql`select code from import_issues where batch_id = ${id}`).map((r) => r.code);
    expect(codes).toEqual(expect.arrayContaining(['OUTRO_CENTRO', 'SEM_COORDENADA', 'LAT_INVALIDA', 'CSV_SEM_DADOS_PESSOAIS']));
    expect((await one(sql`select count(*)::int as n from producers`)).n).toBe(0);
  });

  it('o arquivo guardado até aplicar não tem CPF, e-mail, telefone nem outros centros', async () => {
    const f = await one(sql`select content from import_files where batch_id = ${id}`);
    const stored = Buffer.from(f.content).toString('utf8');
    for (const s of ['11122233344', '55566677788', 'exemplo.invalid', '79999990000', '1970-02-03', 'CPF', 'OUTRO CENTRO']) expect(stored).not.toContain(s);
    expect(stored).toContain('MARIA DE EXEMPLO');
  });

  it('o mesmo arquivo não é conferido duas vezes', async () => {
    await expect(createBatch(sql, upload('cadastro.csv', bytes))).rejects.toMatchObject({ code: 'duplicado' });
  });

  it('aplica: produtores, inativo fora da busca, coordenada de origem CSV, arquivo apagado', async () => {
    await applyBatch(sql, id, null);
    expect((await one(sql`select count(*)::int as n from producers`)).n).toBe(5);
    const inativo = await one(sql`select active from producers where code = '9000030001'`);
    expect(inativo.active).toBe(false);
    expect((await one(sql`select count(*)::int as n from producers where active`)).n).toBe(4);
    const loc = await sql`select distinct source from producer_locations`;
    expect(loc.map((r) => r.source)).toEqual(['produtor_csv']);
    const maria = await one(sql`select p.name, p.supplier_code, r.name as regiao, s.name as sub, f.name as campo, p.lgpd_form_answered
      from producers p join regions r on r.id = p.region_id join subregions s on s.id = p.subregion_id join supervisors f on f.id = p.field_supervisor_id
      where p.code = '9000010001'`);
    expect(maria).toMatchObject({ name: 'MARIA DE EXEMPLO', supplier_code: '900001', regiao: 'REGIAO UM', sub: 'SUB UM', campo: 'SUPERVISOR FICTICIO', lgpd_form_answered: true });
    expect((await one(sql`select count(*)::int as n from import_files where batch_id = ${id}`)).n).toBe(0);
    // nada de dado pessoal nos atributos gravados
    const attrs = JSON.stringify((await sql`select attrs from producers`).map((r) => r.attrs));
    for (const s of ['11122233344', 'exemplo.invalid', '79999990000']) expect(attrs).not.toContain(s);
  });

  it('arquivar e restaurar preservam quem estava inativo', async () => {
    await archiveBatch(sql, id, null);
    expect((await one(sql`select count(*)::int as n from producers where active`)).n).toBe(0);
    await restoreBatch(sql, id, null);
    expect((await one(sql`select count(*)::int as n from producers where active`)).n).toBe(4);
    expect((await one(sql`select active from producers where code = '9000030001'`)).active).toBe(false);
  });

  it('novo CSV que reativa o produtor conta como alterado', async () => {
    // a linha do produtor tem aspas e vírgula no nome; reativa trocando a coluna "Ativo" por X
    const text = Buffer.from(bytes).toString('utf8').replace('9000030001,"ANA, ""A DA ROÇA"" DE EXEMPLO",', '9000030001,"ANA, ""A DA ROÇA"" DE EXEMPLO",X');
    expect(text).not.toBe(Buffer.from(bytes).toString('utf8'));
    const { id: id2 } = await createBatch(sql, upload('cadastro2.csv', Buffer.from(text, 'utf8')));
    const b = (await getBatch(sql, id2))!;
    expect(b.summary).toMatchObject({ novos: 0, alterados: 1, iguais: 4, inativos: 0 });
    await applyBatch(sql, id2, null);
    expect((await one(sql`select active from producers where code = '9000030001'`)).active).toBe(true);
  });
});
