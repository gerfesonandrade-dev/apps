// Coleta agregada: parada de produtor responsável por outros (código curto de números). Fica na rota,
// mas não vira ponto de apoio (não aparece na busca de apoio, que não deve listar pessoas).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MemoryData } from '@/lib/data/memory';
import { PostgresData } from '@/lib/data/postgres';
import { applyBatch, createBatch } from '@/lib/import/batches';
import { unpackUpload } from '@/lib/import/upload';
import { parseRoutesKml } from '@/lib/kml/routes';

const BASE = readFileSync(join(__dirname, '..', 'fixtures', 'routes', 'rotas_exemplo.kml'), 'utf8');
const XML = BASE.replace(/(<Placemark><name>)LAT-TST - LATICINIO TESTE(<\/name>)/g, '$11993 - PESSOA AGREGADORA EXEMPLO$2');

describe('coleta agregada na rota', () => {
  it('memória: a parada fica na rota com o tipo certo e some da busca de apoio', async () => {
    const d = new MemoryData();
    d.loadRoutes(parseRoutesKml(XML).routes);
    const r = (await d.listRoutes({ q: '55901' })).items[0]!;
    const stops = (await d.getRoute(r.id))!.stops;
    expect(stops.find((s) => s.code === '1993')).toMatchObject({ kind: 'apoio', supportKind: 'agregada' });
    expect((await d.searchSupportPoints('agregadora')).total).toBe(0);
    expect((await d.searchSupportPoints('1993')).total).toBe(0);
    expect((await d.searchSupportPoints('balsa')).total).toBe(1); // os apoios de verdade continuam
  });
});

const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)('coleta agregada no banco (Postgres)', () => {
  let sql: postgres.Sql;
  let data: PostgresData;
  beforeAll(async () => {
    if (!/test/i.test(new URL(url!).pathname)) throw new Error('banco de teste precisa ter "test" no nome');
    sql = postgres(url!, { max: 3, prepare: false, onnotice: () => {} });
    data = new PostgresData(sql);
    await sql`truncate import_batches, producers, routes, support_points, regions, subregions, supervisors, app_users, audit_log, producer_erasures, search_log cascade`;
  });
  afterAll(async () => { await sql.end(); });

  it('não vira ponto de apoio; a parada continua na rota, com coordenada, e a conferência registra', async () => {
    const raw = Buffer.from(XML, 'utf8');
    const b = await createBatch(sql, { filename: 'r.kml', kmls: unpackUpload('r.kml', raw).kmls, raw, uploadedBy: null });
    expect((await sql`select count(*)::int as n from import_issues where batch_id = ${b.id} and code = 'COLETA_AGREGADA'`)[0]!.n).toBeGreaterThan(0);
    await applyBatch(sql, b.id, null);
    expect((await sql`select count(*)::int as n from support_points where name ilike '%AGREGADORA%' or code = '1993'`)[0]).toEqual({ n: 0 });
    expect((await sql`select count(*)::int as n from route_stops where name_raw like '1993 - %' and lat is not null`)[0]!.n).toBeGreaterThan(0);
    const r = (await data.listRoutes({ q: '55901' })).items[0]!;
    expect((await data.getRoute(r.id))!.stops.find((s) => s.code === '1993')).toMatchObject({ kind: 'apoio', supportKind: 'agregada', coord: { valid: true } });
    expect((await data.searchSupportPoints('agregadora')).total).toBe(0);
    expect((await data.searchSupportPoints('balsa')).total).toBe(1);
  });
});
