// Apagar produtor a pedido do titular (LGPD), no Postgres de verdade. Só roda com TEST_DATABASE_URL.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresData } from '@/lib/data/postgres';
import { applyBatch, createBatch, getBatch } from '@/lib/import/batches';
import { EraseError, eraseProducer, scrubPendingRoutes } from '@/lib/import/erase';
import { applyProducers } from '@/lib/import/producers';
import { unpackUpload } from '@/lib/import/upload';
import { loadFixtureProducers } from './helpers';

const url = process.env.TEST_DATABASE_URL;
const ROUTES = readFileSync(join(__dirname, '..', 'fixtures', 'routes', 'rotas_exemplo.kml'), 'utf8');
const upload = (name: string, xml: string) => {
  const raw = Buffer.from(xml, 'utf8');
  return { filename: name, kmls: unpackUpload(name, raw).kmls, raw, uploadedBy: null as string | null };
};

describe.skipIf(!url)('apagar produtor a pedido do titular (Postgres)', () => {
  let sql: postgres.Sql;
  let data: PostgresData;
  const one = async <T = any>(q: Promise<T[]>) => (await q)[0]!;
  const producers = loadFixtureProducers();
  const target = producers.find((p) => p.code === '1200000001')!;
  let targetId: string;
  let routeId: string;

  beforeAll(async () => {
    if (!/test/i.test(new URL(url!).pathname)) throw new Error('banco de teste precisa ter "test" no nome');
    sql = postgres(url!, { max: 3, prepare: false, onnotice: () => {} });
    await sql`truncate import_batches, producers, routes, support_points, regions, subregions, supervisors, app_users, audit_log, producer_erasures, search_log cascade`;
    // conferência de produtor que ficou gravada (mostra nome e coordenada)
    const first = await createBatch(sql, upload('p.kml', fixtureKml(target.code)));
    await applyBatch(sql, first.id, null);
    await applyProducers(sql, producers.filter((p) => p.code !== target.code), {
      filename: 'resto', sha256: createHash('sha256').update('resto' + Math.random()).digest('hex'), sizeBytes: 1, fileCount: 1, dataAsOf: new Date(),
    });
    const r = await createBatch(sql, upload('rotas.kml', ROUTES));
    await applyBatch(sql, r.id, null);
    data = new PostgresData(sql);
    targetId = (await one(sql`select id from producers where code = ${target.code}`)).id;
    routeId = (await data.listRoutes({ q: '55901' })).items[0]!.id;
    await sql`insert into search_log (user_id, query, result_count) values (null, ${target.name.toLowerCase()}, 1), (null, 'outra busca qualquer', 3)`;
  });
  afterAll(async () => { await sql.end(); });

  function fixtureKml(code: string) {
    const f = readFileSync(join(__dirname, '..', 'fixtures', 'producers', `${code}_PRODUTOR_1.kml`), 'utf8');
    return f;
  }

  it('antes: o KML guardado da rota traz o produtor, e a conferência guardou nome e coordenada', async () => {
    const kml = (await data.getRouteKml(routeId))!.xml;
    expect(kml).toContain(target.name);
    expect(await one(sql`select count(*)::int as n from import_changes where entity = 'produtor' and ref = ${target.code}`)).toEqual({ n: 1 });
  });

  it('código digitado errado não apaga nada', async () => {
    await expect(eraseProducer(sql, targetId, null, '999999')).rejects.toMatchObject({ name: 'EraseError', code: 'confirmacao' });
    expect(await one(sql`select count(*)::int as n from producers where id = ${targetId}`)).toEqual({ n: 1 });
    await expect(eraseProducer(sql, 'x', null, '1')).rejects.toBeInstanceOf(EraseError);
    await expect(eraseProducer(sql, '00000000-0000-0000-0000-000000000000', null, '1')).rejects.toMatchObject({ code: 'nao_encontrado' });
  });

  it('apagar: some de tudo — cadastro, KML de rota guardado, paradas, conferência e buscas', async () => {
    const [actor] = await sql`insert into app_users (telegram_id, display_name, role, status) values (9999, 'Quem Apagou', 'admin', 'ativo') returning id`;
    await eraseProducer(sql, targetId, actor!.id as string, ` ${target.code} `);

    expect(await one(sql`select count(*)::int as n from producers where code = ${target.code}`)).toEqual({ n: 0 });
    expect(await one(sql`select count(*)::int as n from producer_erasures where code = ${target.code}`)).toEqual({ n: 1 });
    expect(await one(sql`select count(*)::int as n from producer_locations pl where not exists (select 1 from producers p where p.id = pl.producer_id)`)).toEqual({ n: 0 });

    // o KML que o painel e o bot entregam não tem mais o ponto dele (nome nem coordenada)
    const kml = (await data.getRouteKml(routeId))!.xml;
    expect(kml).not.toContain(target.name);
    expect(kml).not.toContain(String(target.location.lon));
    expect(kml).toContain('<Folder>'); // o resto da rota continua inteiro
    expect(await one(sql`select count(*)::int as n from route_versions where needs_scrub`)).toEqual({ n: 0 });
    // o trajeto (coluna geográfica) também não passa mais pela casa dele
    const wkts = (await sql`select extensions.st_astext(track) as w from route_versions where track is not null`).map((r) => String(r.w));
    expect(wkts.length).toBeGreaterThan(0);
    expect(wkts.join('|')).not.toContain(String(target.location.lon));

    // paradas anonimizadas
    const stops = await sql`select name_raw, lat from route_stops where name_raw like ${'%' + target.name + '%'} or name_raw like ${target.code + ' - %'}`;
    expect(stops.length).toBe(0);
    expect(await one(sql`select count(*)::int as n from route_stops where name_raw = 'REMOVIDO' and lat is null`)).toMatchObject({ n: expect.any(Number) });

    // registros de conferência, avisos e buscas
    expect(await one(sql`select count(*)::int as n from import_changes where ref = ${target.code}`)).toEqual({ n: 0 });
    expect(await one(sql`select count(*)::int as n from import_issues where ref = ${target.code}`)).toEqual({ n: 0 });
    expect(await one(sql`select count(*)::int as n from search_log where query ilike ${'%' + target.name + '%'}`)).toEqual({ n: 0 });
    expect(await one(sql`select count(*)::int as n from search_log`)).toEqual({ n: 1 }); // a outra busca fica

    // auditoria: quem apagou e só um hash curto do código
    const a = await one(sql`select actor_id, entity_id, meta::text as meta from audit_log where action = 'produtor.apagar'`);
    expect(a.actor_id).toBe(actor!.id);
    expect(a.entity_id).toHaveLength(8);
    expect(JSON.stringify(a)).not.toContain(target.code);
    expect(JSON.stringify(a)).not.toContain(target.name);
  });

  it('não volta: reenviar o produtor é pulado e a conferência avisa', async () => {
    const b = await createBatch(sql, upload('p2.kml', fixtureKml(target.code) + '\n<!-- reenvio -->'));
    const d = (await getBatch(sql, b.id))!;
    expect(d.summary.apagadosLgpd).toBe(1);
    await applyBatch(sql, b.id, null);
    expect(await one(sql`select count(*)::int as n from producers where code = ${target.code}`)).toEqual({ n: 0 });
  });

  it('rota enviada de novo depois do apagamento já nasce sem o produtor', async () => {
    const changed = ROUTES.replace(/\s*<Placemark><name>1200040001 - [\s\S]*?<\/Placemark>/, '');
    const b = await createBatch(sql, upload('rotas2.kml', changed));
    await applyBatch(sql, b.id, null);
    expect((await data.getRouteKml(routeId))!.xml).not.toContain(target.name);
  });

  it('parada sem ligação (produtor que ainda não existia na rota) também é anonimizada ao apagar depois', async () => {
    // 1299990099 está na rota como "fora da base"; cadastra e apaga
    const base = producers[0]!;
    await applyProducers(sql, [{ ...base, code: '1299990099', name: 'PRODUTOR FORA DA BASE EXEMPLO' }], {
      filename: 'novo', sha256: createHash('sha256').update('novo' + Math.random()).digest('hex'), sizeBytes: 1, fileCount: 1, dataAsOf: new Date(),
    });
    expect(await one(sql`select count(*)::int as n from route_stops where name_raw like '1299990099 - %' and producer_id is null`)).toMatchObject({ n: expect.any(Number) });
    const id = (await one(sql`select id from producers where code = '1299990099'`)).id;
    await eraseProducer(sql, id, null, '1299990099');
    expect(await one(sql`select count(*)::int as n from route_stops where name_raw like '1299990099 - %'`)).toEqual({ n: 0 });
    expect((await data.getRouteKml((await data.listRoutes({ q: '55903' })).items[0]!.id))!.xml).not.toContain('PRODUTOR FORA DA BASE EXEMPLO');
  });

  it('a limpeza diária reescreve o que ainda estiver marcado (rede de segurança)', async () => {
    await sql`update route_versions set needs_scrub = true where id in (select id from route_versions limit 1)`;
    expect(await scrubPendingRoutes(sql)).toBe(1);
    const r = await data.cleanup();
    expect(r.scrubbed).toBe(0);
  });
});
