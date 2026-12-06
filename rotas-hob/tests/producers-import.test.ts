// Importação de produtores pelo painel, no Postgres de verdade: conferir, aplicar, arquivar,
// restaurar, LGPD. Só roda com TEST_DATABASE_URL (apaga dados do banco de teste).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyBatch, archiveBatch, createBatch, getBatch, restoreBatch } from '@/lib/import/batches';
import { unpackUpload, UploadError } from '@/lib/import/upload';

const url = process.env.TEST_DATABASE_URL;
const DIR = join(__dirname, '..', 'fixtures', 'producers');
const files = () => readdirSync(DIR).filter((f) => f.endsWith('.kml')).sort();

/** ZIP com os KMLs de produtores; `edit` altera o texto de um arquivo (para simular mudança). */
function zipOf(edit?: (name: string, xml: string) => string) {
  const entries: Record<string, Uint8Array> = {};
  for (const f of files()) {
    const xml = readFileSync(join(DIR, f), 'utf8');
    entries[f] = strToU8(edit ? edit(f, xml) : xml);
  }
  return zipSync(entries);
}
const upload = (name: string, raw: Uint8Array, dataAsOf?: Date) => ({
  filename: name, kmls: unpackUpload(name, raw).kmls, raw, uploadedBy: null as string | null, ...(dataAsOf ? { dataAsOf } : {}),
});

describe.skipIf(!url)('importação de produtores pelo painel (Postgres)', () => {
  let sql: postgres.Sql;
  const one = async <T = any>(q: Promise<T[]>) => (await q)[0]!;
  let first: string;
  let planned: Record<string, any>;

  beforeAll(async () => {
    if (!/test/i.test(new URL(url!).pathname)) throw new Error('banco de teste precisa ter "test" no nome');
    sql = postgres(url!, { max: 3, prepare: false, onnotice: () => {} });
    await sql`truncate import_batches, producers, routes, support_points, regions, subregions, supervisors, app_users, audit_log, producer_erasures cascade`;
  });
  afterAll(async () => { await sql.end(); });

  it('confere sem mudar nada vigente e guarda o arquivo até aplicar', async () => {
    const { id } = await createBatch(sql, upload('produtores.zip', zipOf(), new Date('2026-12-05T15:00:00Z')));
    first = id;
    const b = (await getBatch(sql, id))!;
    expect(b.kind).toBe('produtores');
    expect(b.status).toBe('conferido');
    planned = b.summary;
    // cada código conta uma vez; o que repete traz só outra coordenada
    expect(planned).toMatchObject({ novos: planned.produtores, alterados: 0, iguais: 0, apagadosLgpd: 0 });
    expect(planned.coordenadasNovas).toBeGreaterThan(planned.produtores);
    expect(planned.coordenadasInvalidas).toBeGreaterThanOrEqual(1);
    expect(b.issueList.some((i) => i.code === 'LAT_INVALIDA' && i.severity === 'aviso')).toBe(true);
    expect(b.changeTotals['produtor:novo']).toBe(planned.novos);
    expect(await one(sql`select count(*)::int as n from producers`)).toEqual({ n: 0 });
    expect(await one(sql`select count(*)::int as n from import_files where batch_id = ${id}`)).toEqual({ n: 1 });
  });

  it('recusa o mesmo arquivo enquanto espera conferência', async () => {
    await expect(createBatch(sql, upload('produtores.zip', zipOf()))).rejects.toMatchObject({ code: 'duplicado', batchId: first });
  });

  it('aplica: os números batem com a conferência, a data dos dados vale e o arquivo é apagado', async () => {
    const res = await applyBatch(sql, first, null);
    // o apply conta por linha do arquivo: o código repetido cai em "sem mudança"
    expect(res).toMatchObject({ created: planned.novos, updated: 0, unchanged: planned.coordenadasNovas - planned.produtores, newLocations: planned.coordenadasNovas, invalidLocations: planned.coordenadasInvalidas });
    expect(await one(sql`select count(*)::int as n from producers`)).toEqual({ n: planned.produtores });
    expect((await one(sql`select data_as_of from producers where code = '1200000001'`)).data_as_of.toISOString()).toBe('2026-12-05T15:00:00.000Z');
    expect(await one(sql`select count(*)::int as n from import_files`)).toEqual({ n: 0 });
    const b = (await getBatch(sql, first))!;
    expect(b.status).toBe('aplicado');
    // as mudanças gravadas na conferência não foram duplicadas pela aplicação
    expect(b.changeTotals['produtor:novo']).toBe(planned.novos);
    expect(await one(sql`select count(*)::int as n from import_issues where batch_id = ${first} and code = 'LAT_INVALIDA'`)).toEqual({ n: planned.coordenadasInvalidas });
    expect(await one(sql`select count(*)::int as n from audit_log where action = 'importacao.aplicar'`)).toEqual({ n: 1 });
  });

  it('CPF do arquivo não fica em nenhuma tabela depois de aplicar', async () => {
    const cpf = '10000000001';
    const hit = await sql`select 1 from producers where attrs::text like ${'%' + cpf + '%'} or name like ${'%' + cpf + '%'} or address like ${'%' + cpf + '%'}`;
    expect(hit.length).toBe(0);
  });

  let second: string;
  it('segundo envio: acha só o que mudou e arquivar volta ao estado anterior', async () => {
    const edit = (n: string, xml: string) => (n.startsWith('1200010001_') ? xml.replace('<Placemark><name>1200010001 - ', '<Placemark><name>1200010001 - NOME NOVO ') : xml);
    const { id } = await createBatch(sql, upload('produtores2.zip', zipOf(edit)));
    second = id;
    const b = (await getBatch(sql, id))!;
    expect(b.summary).toMatchObject({ alterados: 1, novos: 0, coordenadasNovas: 0 });
    expect(b.changeList.find((c) => c.change === 'alterado')).toMatchObject({ ref: '1200010001' });
    await applyBatch(sql, id, null);
    const novo = (await one(sql`select name from producers where code = '1200010001'`)).name as string;
    expect(novo).toContain('NOME NOVO');
    await archiveBatch(sql, id, null);
    expect((await one(sql`select name from producers where code = '1200010001'`)).name).not.toContain('NOME NOVO');
    await restoreBatch(sql, id, null);
    expect((await one(sql`select name from producers where code = '1200010001'`)).name).toContain('NOME NOVO');
  });

  it('produtor apagado a pedido do titular é pulado e avisado na conferência', async () => {
    const [p] = await sql`select id from producers where code = '1200020001'`;
    await sql`select hob_erase_producer(${p!.id}, null)`;
    const { id } = await createBatch(sql, upload('produtores3.zip', zipOf((n, xml) => (n.startsWith('1200030001_') ? xml.replace('<Placemark><name>1200030001 - ', '<Placemark><name>1200030001 - OUTRO ') : xml))));
    const b = (await getBatch(sql, id))!;
    expect(b.summary.apagadosLgpd).toBe(1);
    expect(b.issueList.some((i) => i.code === 'APAGADO_LGPD')).toBe(true);
    await applyBatch(sql, id, null);
    expect(await one(sql`select count(*)::int as n from producers where code = '1200020001'`)).toEqual({ n: 0 });
  });

  it('arquivo sem rota nem produtor é recusado com explicação', async () => {
    const kml = Buffer.from('<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>qualquer</name><Point><coordinates>-37,-10,0</coordinates></Point></Placemark></Document></kml>');
    await expect(createBatch(sql, { filename: 'x.kml', kmls: unpackUpload('x.kml', kml).kmls, raw: kml, uploadedBy: null })).rejects.toBeInstanceOf(UploadError);
  });

  it('limpeza diária apaga envio parado há mais de 7 dias (com o arquivo) e preserva o aplicado', async () => {
    const { PostgresData } = await import('@/lib/data/postgres');
    const velho = await createBatch(sql, upload('velho.zip', zipOf((n, xml) => (n.startsWith('1200040001_') ? xml.replace('<Placemark><name>1200040001 - ', '<Placemark><name>1200040001 - VELHO ') : xml))));
    const recente = await createBatch(sql, upload('recente.zip', zipOf((n, xml) => (n.startsWith('1200050001_') ? xml.replace('<Placemark><name>1200050001 - ', '<Placemark><name>1200050001 - RECENTE ') : xml))));
    await sql`update import_batches set created_at = now() - interval '8 days' where id = ${velho.id}`;
    await sql`update import_batches set created_at = now() - interval '30 days' where id = ${first}`; // aplicado: fica
    const r = await new PostgresData(sql).cleanup();
    expect(r.uploads).toBe(1);
    expect(await one(sql`select count(*)::int as n from import_batches where id = ${velho.id}`)).toEqual({ n: 0 });
    expect(await one(sql`select count(*)::int as n from import_files where batch_id = ${velho.id}`)).toEqual({ n: 0 });
    expect(await one(sql`select count(*)::int as n from import_batches where id = ${recente.id}`)).toEqual({ n: 1 });
    expect(await one(sql`select count(*)::int as n from import_batches where id = ${first}`)).toEqual({ n: 1 });
    expect(await one(sql`select count(*)::int as n from audit_log where action = 'importacao.expirar'`)).toEqual({ n: 1 });
  });

  it('envio de produtores aplicado duas vezes não é possível (estado)', async () => {
    await expect(applyBatch(sql, first, null)).rejects.toMatchObject({ code: 'estado' });
  });
});
