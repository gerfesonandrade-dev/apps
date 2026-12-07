// O KML real de rotas traz "CPF: 11 dígitos" na descrição de cada produtor. O CPF não pode ser guardado
// nem sair no download. Banco: só roda com TEST_DATABASE_URL.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresData } from '@/lib/data/postgres';
import { applyBatch, createBatch } from '@/lib/import/batches';
import { parseRoutesKml, stripCpf } from '@/lib/kml/routes';
import { unpackUpload } from '@/lib/import/upload';

const ROUTES = readFileSync(join(__dirname, '..', 'fixtures', 'routes', 'rotas_exemplo.kml'), 'utf8');
// põe um CPF fictício (formato do export) na descrição de cada ponto de produtor
const withCpf = (xml: string, cpf: string) =>
  xml.replace(/(<Placemark><name>\d{6,12} - [^<]*<\/name>)/g, `$1<description>FAZENDA EXEMPLO S/N&lt;br&gt;CPF: ${cpf}&lt;br&gt;Código Fornecedor: 1.0</description>`);

describe('stripCpf', () => {
  it('troca o número, com ou sem pontuação, e deixa o resto da descrição', () => {
    const r = stripCpf('a&lt;br&gt;CPF: 10000000001&lt;br&gt;b CPF:100.000.000-01 c CPF : 12 d');
    expect(r.removed).toBe(2);
    expect(r.xml).toBe('a&lt;br&gt;CPF: removido&lt;br&gt;b CPF:removido c CPF : 12 d');
  });
  it('sem CPF não muda nada', () => {
    expect(stripCpf('<a>nada</a>')).toEqual({ xml: '<a>nada</a>', removed: 0 });
  });
});

describe('rotas com CPF no KML', () => {
  it('o KML lido já sai sem o CPF; o mesmo arquivo com outro CPF tem o mesmo hash (não vira versão nova)', () => {
    const a = parseRoutesKml(withCpf(ROUTES, '10000000001')).routes;
    const b = parseRoutesKml(withCpf(ROUTES, '10000000002')).routes;
    expect(a.length).toBeGreaterThan(0);
    for (const r of a) {
      expect(r.kmlXml).not.toMatch(/\d{11}/);
      expect(r.kmlXml).toContain('CPF: removido');
    }
    expect(a.map((r) => r.kmlSha256)).toEqual(b.map((r) => r.kmlSha256));
  });
});

const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)('CPF no banco (Postgres)', () => {
  let sql: postgres.Sql;
  let data: PostgresData;
  beforeAll(async () => {
    if (!/test/i.test(new URL(url!).pathname)) throw new Error('banco de teste precisa ter "test" no nome');
    sql = postgres(url!, { max: 3, prepare: false, onnotice: () => {} });
    data = new PostgresData(sql);
    await sql`truncate import_batches, producers, routes, support_points, regions, subregions, supervisors, app_users, audit_log, producer_erasures, search_log cascade`;
  });
  afterAll(async () => { await sql.end(); });

  it('importar e aplicar: nem o KML guardado nem o download têm CPF; a conferência avisa', async () => {
    const xml = withCpf(ROUTES, '10000000001');
    const raw = Buffer.from(xml, 'utf8');
    const b = await createBatch(sql, { filename: 'r.kml', kmls: unpackUpload('r.kml', raw).kmls, raw, uploadedBy: null });
    expect((await sql`select count(*)::int as n from import_issues where batch_id = ${b.id} and code = 'CPF_NO_KML'`)[0]).toEqual({ n: 1 });
    await applyBatch(sql, b.id, null);
    expect((await sql`select count(*)::int as n from route_versions where kml_xml ~ '[0-9]{11}'`)[0]).toEqual({ n: 0 });
    const route = (await data.listRoutes({ q: '55901' })).items[0]!;
    const kml = (await data.getRouteKml(route.id))!.xml;
    expect(kml).not.toMatch(/10000000001/);
    expect(kml).toContain('CPF: removido');
  });

  it('a limpeza diária tira o CPF de KML que já estava guardado (rede de segurança)', async () => {
    await sql`update route_versions set kml_xml = replace(kml_xml, 'CPF: removido', 'CPF: 10000000009') where id in (select id from route_versions limit 1)`;
    expect((await sql`select count(*)::int as n from route_versions where kml_xml ~ 'CPF: 10000000009'`)[0]!.n).toBeGreaterThan(0);
    const r = await data.cleanup();
    expect(r.scrubbed).toBeGreaterThan(0);
    expect((await sql`select count(*)::int as n from route_versions where kml_xml ~ '[0-9]{11}'`)[0]).toEqual({ n: 0 });
  });
});
