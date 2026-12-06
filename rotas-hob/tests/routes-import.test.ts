// Importação de rotas no Postgres de verdade: conferir, aplicar, versões, arquivar/restaurar, LGPD.
// Só roda com TEST_DATABASE_URL (apaga dados do banco de teste).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { zipSync, strToU8 } from 'fflate';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresData } from '@/lib/data/postgres';
import { applyBatch, archiveBatch, BatchError, createRouteBatch, discardBatch, getBatch, listBatches, restoreBatch } from '@/lib/import/batches';
import { applyProducers } from '@/lib/import/producers';
import { unpackUpload } from '@/lib/import/upload';
import { loadFixtureProducers } from './helpers';

const url = process.env.TEST_DATABASE_URL;
const FIXTURE = readFileSync(join(__dirname, '..', 'fixtures', 'routes', 'rotas_exemplo.kml'), 'utf8');

const upload = (name: string, xml: string) => {
  const raw = Buffer.from(xml, 'utf8');
  return { filename: name, kmls: unpackUpload(name, raw).kmls, raw, uploadedBy: null as string | null };
};

describe.skipIf(!url)('importação de rotas (Postgres)', () => {
  let sql: postgres.Sql;
  let data: PostgresData;
  const one = async <T = any>(q: Promise<T[]>) => (await q)[0]!;

  beforeAll(async () => {
    if (!/test/i.test(new URL(url!).pathname)) throw new Error('banco de teste precisa ter "test" no nome');
    sql = postgres(url!, { max: 3, prepare: false, onnotice: () => {} });
    await sql`truncate import_batches, producers, routes, support_points, regions, subregions, supervisors, app_users, audit_log, producer_erasures cascade`;
    const producers = loadFixtureProducers();
    await applyProducers(sql, producers, {
      filename: 'fixtures', sha256: createHash('sha256').update('produtores-' + Math.random()).digest('hex'),
      sizeBytes: 1, fileCount: producers.length, dataAsOf: new Date('2026-12-05T16:27:00Z'),
    });
    data = new PostgresData(sql);
  });
  afterAll(async () => { await sql.end(); });

  let first: string;
  let second: string;

  it('confere sem mudar nada vigente', async () => {
    const { id } = await createRouteBatch(sql, upload('rotas.kml', FIXTURE));
    first = id;
    const b = (await getBatch(sql, id))!;
    expect(b.status).toBe('conferido');
    expect(b.summary).toMatchObject({ routes: 3, novas: 3, alteradas: 0, iguais: 0, ausentes: 0, paradas: 20, produtoresForaDaBase: 1, apoiosNovos: 4 });
    expect(b.issueList.map((i) => i.code).sort()).toEqual(['LAT_INVALIDA', 'PRODUTOR_FORA_DA_BASE']);
    expect(b.changeTotals['rota:novo']).toBe(3);
    expect(await one(sql`select count(*)::int as n from routes`)).toEqual({ n: 0 });          // nada aplicado ainda
    expect(await one(sql`select count(*)::int as n from import_files where batch_id = ${id}`)).toEqual({ n: 1 });
    expect((await data.stats()).routes).toBe(0);
  });

  it('recusa o mesmo arquivo enquanto o lote está esperando', async () => {
    await expect(createRouteBatch(sql, upload('rotas.kml', FIXTURE))).rejects.toMatchObject({ name: 'BatchError', code: 'duplicado', batchId: first });
  });

  it('aplica: rotas vigentes, paradas em ordem, trajeto, apoios e produtor ligado à rota', async () => {
    const res = await applyBatch(sql, first, null);
    expect(res).toMatchObject({ novas: 3, alteradas: 0, iguais: 0, paradas: 20, apoiosNovos: 4 });
    const b = (await getBatch(sql, first))!;
    expect(b.status).toBe('aplicado');
    expect(b.summary.aplicado).toMatchObject({ novas: 3 });
    expect(await one(sql`select count(*)::int as n from import_files`)).toEqual({ n: 0 });   // arquivo apagado

    const list = await data.listRoutes();
    expect(list.total).toBe(3);
    expect(list.items.map((r) => r.label)).toEqual(['55901 D', '55902 D', '55903 R']);
    expect(list.items[0]).toMatchObject({ stopCount: 7, producerCount: 5, supportCount: 2, distanceKm: 38.5, plannedAt: '2026-12-04T19:42:00.000Z' });
    expect((await data.listRoutes({ q: '55903 r' })).items.map((r) => r.label)).toEqual(['55903 R']);
    expect((await data.listRoutes({ q: '5590' })).total).toBe(3);
    expect((await data.listRoutes({ q: '%' })).total).toBe(0);

    const r1 = (await data.getRoute(list.items[0]!.id))!;
    expect(r1.stops.map((s) => s.seq)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(r1.stops[0]).toMatchObject({ kind: 'apoio', name: 'LATICINIO TESTE', code: 'LAT-TST', supportKind: 'laticinio' });
    expect(r1.stops[1]).toMatchObject({ kind: 'produtor', name: 'MARIA DAS DORES EXEMPLO', code: '1200000001' });
    expect(r1.stops[1]!.producerId).toBeTruthy();

    const track = await one(sql`select track is not null as ok from route_versions rv join routes r on r.id = rv.route_id where r.label = '55901 D'`);
    expect(track.ok).toBe(true);
    // o produtor sabe em quais rotas está
    const maria = (await data.searchProducers('1200000001')).items[0]!;
    expect((await data.getProducerRoutes(maria.id)).map((x) => `${x.label}#${x.seq}`)).toEqual(['55901 D#2', '55903 R#2']);
    expect((await data.stats()).routes).toBe(3);
  });

  it('parada de produtor fora da base fica na rota, sem ficha', async () => {
    const r = (await data.listRoutes({ q: '55903' })).items[0]!;
    const detail = (await data.getRoute(r.id))!;
    const out = detail.stops.find((s) => s.code === '1299990099')!;
    expect(out).toMatchObject({ kind: 'produtor', name: 'PRODUTOR FORA DA BASE EXEMPLO' });
    expect(out.producerId).toBeUndefined();
  });

  it('apoio com latitude fora da faixa é gravado como veio e marcado inválido', async () => {
    const balsa = await one(sql`select lat, is_valid, geom is null as no_geom from support_points where name = 'BALSA TESTE'`);
    expect(Number(balsa.lat)).toBe(-310.5);
    expect(balsa.is_valid).toBe(false);
    expect(balsa.no_geom).toBe(true);
  });

  it('o download devolve o KML da rota como veio', async () => {
    const r = (await data.listRoutes({ q: '55902' })).items[0]!;
    const kml = (await data.getRouteKml(r.id))!;
    expect(kml.filename).toBe('rota-55902-D.kml');
    const folder = FIXTURE.slice(FIXTURE.indexOf('<Folder><name>55902 D'), FIXTURE.indexOf('</Folder>\n    <Folder><name>55903 R') + '</Folder>'.length);
    expect(kml.xml).toContain(folder);
    expect(kml.xml.startsWith('<?xml')).toBe(true);
  });

  it('recusa reaplicar e reenviar o mesmo arquivo', async () => {
    await expect(applyBatch(sql, first, null)).rejects.toThrow(/conferido/);
    await expect(createRouteBatch(sql, upload('rotas.kml', FIXTURE))).rejects.toThrow(/já foi aplicado/);
  });

  it('novo envio: só a rota que mudou ganha versão; a que não veio continua', async () => {
    // tira a última parada de produtor da 55901 D e deixa a 55903 R de fora
    const changed = FIXTURE.replace(/\s*<Placemark><name>1200040001 - [\s\S]*?<\/Placemark>/, '');
    const withoutR = changed.slice(0, changed.indexOf('    <Folder><name>55903 R')) + '  </Document>\n</kml>\n';
    const { id } = await createRouteBatch(sql, upload('rotas2.kml', withoutR));
    second = id;
    const b = (await getBatch(sql, id))!;
    expect(b.summary).toMatchObject({ routes: 2, novas: 0, alteradas: 1, iguais: 1, ausentes: 1 });
    expect(b.changeList.filter((c) => c.entity === 'rota').map((c) => `${c.ref}:${c.change}`).sort())
      .toEqual(['55901 D:alterado', '55903 R:ausente_no_envio']);

    await applyBatch(sql, id, null);
    expect(await one(sql`select count(*)::int as n from route_versions rv join routes r on r.id = rv.route_id where r.label = '55901 D'`)).toEqual({ n: 2 });
    expect((await data.listRoutes()).total).toBe(3);   // a 55903 R continua vigente
    expect((await data.listRoutes({ q: '55901' })).items[0]!.producerCount).toBe(4);
    expect(await one(sql`select count(*)::int as n from route_versions where is_current`)).toEqual({ n: 3 });
  });

  it('arquivar o segundo envio devolve a versão anterior; restaurar traz a nova de volta', async () => {
    const stopsOf = async () => (await data.getRoute((await data.listRoutes({ q: '55901' })).items[0]!.id))!.stops.length;
    expect(await stopsOf()).toBe(6);
    await archiveBatch(sql, second, null);
    expect((await getBatch(sql, second))!.status).toBe('arquivado');
    expect(await stopsOf()).toBe(7);
    await expect(archiveBatch(sql, second, null)).rejects.toMatchObject({ name: 'BatchError', code: 'estado' });
    await restoreBatch(sql, second, null);
    expect((await getBatch(sql, second))!.status).toBe('aplicado');
    expect(await stopsOf()).toBe(6);
    await expect(restoreBatch(sql, second, null)).rejects.toMatchObject({ code: 'estado' });
    await expect(archiveBatch(sql, 'x', null)).rejects.toMatchObject({ code: 'nao_encontrado' });
  });

  it('histórico de versões: a vigente primeiro, a anterior guardada, e o arquivamento aparece', async () => {
    const id = (await data.listRoutes({ q: '55901' })).items[0]!.id;
    let v = await data.listRouteVersions(id);
    expect(v.map((x) => [x.current, x.stopCount, x.batchStatus])).toEqual([[true, 6, 'aplicado'], [false, 7, 'aplicado']]);
    expect(v[0]!.batchId).toBe(second);
    await archiveBatch(sql, second, null);
    v = await data.listRouteVersions(id);
    // arquivado: a anterior volta a valer e a versão do envio arquivado fica marcada, sem sumir
    expect(v.map((x) => [x.current, x.stopCount, x.batchStatus]).sort()).toEqual([[false, 6, 'arquivado'], [true, 7, 'aplicado']]);
    await restoreBatch(sql, second, null);
    expect((await data.listRouteVersions(id))[0]!.current).toBe(true);
    expect(await data.listRouteVersions('nao-existe')).toEqual([]);
    expect(await data.listRouteVersions('00000000-0000-0000-0000-000000000000')).toEqual([]);
  });

  it('coordenada nova de produtor cadastrado é somada, sem escolher nem corrigir', async () => {
    const moved = FIXTURE.replace('-37.6000000,-10.2000000', '-37.7000000,-10.3000000').replace('55903 R - 55903 R - 05/12/2026 06:10', '55903 R - 55903 R - 06/12/2026 06:10');
    const { id } = await createRouteBatch(sql, upload('rotas3.kml', moved));
    const b = (await getBatch(sql, id))!;
    expect(b.summary.coordenadasNovas).toBe(1);
    expect(b.changeList.find((c) => c.entity === 'coordenada')).toMatchObject({ ref: '1200000001', change: 'novo', after: { lat: -10.3, lon: -37.7 } });
    await applyBatch(sql, id, null);
    const locs = await sql`select l.lat, l.source from producer_locations l join producers p on p.id = l.producer_id where p.code = '1200000001' order by l.created_at, l.lat`;
    expect(locs.map((l) => Number(l.lat)).sort()).toEqual([-10.3, -10.2, -10.1306733].sort());
    expect(locs.some((l) => l.source === 'rota_kml')).toBe(true);
  });

  it('descartar apaga o envio e o arquivo guardado; aplicado não se descarta', async () => {
    const other = FIXTURE.replace('55901 D - 55901 D', '55904 D - 55904 D');
    const { id } = await createRouteBatch(sql, upload('rotas4.kml', other));
    await discardBatch(sql, id, null);
    expect(await getBatch(sql, id)).toBeNull();
    expect(await one(sql`select count(*)::int as n from import_files`)).toEqual({ n: 0 });
    await expect(discardBatch(sql, first, null)).rejects.toThrow(BatchError);
  });

  it('produtor apagado a pedido não volta: parada anonimizada e KML guardado sem ele', async () => {
    const victim = await one(sql`select id from producers where code = '1200010001'`);
    await sql`select hob_erase_producer(${victim.id})`;
    const next = FIXTURE.replace('04/12/2026 16:42', '04/12/2026 18:00');   // muda o hash da 55901 D
    const { id } = await createRouteBatch(sql, upload('rotas5.kml', next));
    const b = (await getBatch(sql, id))!;
    expect(b.summary.paradasDeApagados).toBe(1);
    expect(b.issueList.some((i) => i.code === 'APAGADO_LGPD')).toBe(true);
    expect(b.issueList.every((i) => !i.message.includes('1200010001'))).toBe(true);
    await applyBatch(sql, id, null);
    const row = await one(sql`
      select rv.kml_xml, (select count(*)::int from route_stops s where s.route_version_id = rv.id and s.name_raw = 'PRODUTOR REMOVIDO') as anon
      from route_versions rv join routes r on r.id = rv.route_id where r.label = '55901 D' and rv.is_current`);
    expect(row.kml_xml).not.toContain('1200010001');
    expect(row.anon).toBe(1);
    expect(await one(sql`select count(*)::int as n from route_stops where name_raw like '%1200010001%' and route_version_id in (select id from route_versions where is_current)`)).toEqual({ n: 0 });
  });

  it('lista os envios, mais recente primeiro, e grava a auditoria sem o conteúdo', async () => {
    const list = await listBatches(sql);
    expect(list[0]!.createdAt >= list[list.length - 1]!.createdAt).toBe(true);
    const audit = await sql`select action from audit_log where action like 'importacao.%' order by created_at`;
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['importacao.conferir', 'importacao.aplicar', 'importacao.descartar']));
  });

  it('aceita ZIP com KML dentro', async () => {
    const zip = zipSync({ 'rotas/rotas_exemplo.kml': strToU8(FIXTURE.replace('55902 D - 55902 D', '55906 D - 55906 D')), 'leia-me.txt': strToU8('x') });
    const { kmls, raw } = unpackUpload('envio.zip', zip);
    expect(kmls.map((k) => k.name)).toEqual(['rotas/rotas_exemplo.kml']);
    const { id } = await createRouteBatch(sql, { filename: 'envio.zip', kmls, raw, uploadedBy: null });
    const b = (await getBatch(sql, id))!;
    expect(b.fileCount).toBe(1);
    expect(b.summary.routes).toBe(3);
    await discardBatch(sql, id, null);
  });
});
