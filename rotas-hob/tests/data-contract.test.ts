// O mesmo conjunto de testes roda na camada de memória e, se TEST_DATABASE_URL existir, no Postgres
// de verdade. Garante que trocar uma pela outra não muda o comportamento que bot e painel veem.
import { createHash } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MemoryData } from '@/lib/data/memory';
import { PostgresData } from '@/lib/data/postgres';
import type { DataLayer } from '@/lib/data/types';
import { applyBatch, createRouteBatch } from '@/lib/import/batches';
import { applyProducers } from '@/lib/import/producers';
import { unpackUpload } from '@/lib/import/upload';
import { parseRoutesKml } from '@/lib/kml/routes';
import { loadFixtureProducers, ROUTES_FIXTURE } from './helpers';

const url = process.env.TEST_DATABASE_URL;
const producers = loadFixtureProducers();

async function memory(): Promise<{ data: DataLayer; close: () => Promise<void> }> {
  const d = new MemoryData({ dataAsOf: '2026-12-05T16:27:00.000Z' });
  d.loadProducers(producers);
  d.loadRoutes(parseRoutesKml(ROUTES_FIXTURE).routes);
  return { data: d, close: async () => {} };
}

async function pg(): Promise<{ data: DataLayer; close: () => Promise<void> }> {
  if (!url) throw new Error('sem TEST_DATABASE_URL');
  if (!/test/i.test(new URL(url).pathname)) throw new Error('TEST_DATABASE_URL precisa apontar para um banco com "test" no nome (os dados são apagados)');
  const sql = postgres(url, { max: 3, prepare: false, onnotice: () => {} });
  await sql`truncate import_batches, producers, routes, support_points, regions, subregions, supervisors, app_users, tg_updates, audit_log, producer_erasures, search_log cascade`;
  await applyProducers(sql, producers, {
    filename: 'fixtures', sha256: createHash('sha256').update(String(Math.random())).digest('hex'),
    sizeBytes: 1, fileCount: producers.length, dataAsOf: new Date('2026-12-05T16:27:00Z'),
  });
  const raw = Buffer.from(ROUTES_FIXTURE, 'utf8');
  const { id } = await createRouteBatch(sql, { filename: 'rotas.kml', kmls: unpackUpload('rotas.kml', raw).kmls, raw, uploadedBy: null });
  await applyBatch(sql, id, null);
  return { data: new PostgresData(sql), close: () => sql.end() };
}

const targets: [string, () => Promise<{ data: DataLayer; close: () => Promise<void> }>][] = [['memória', memory]];
if (url) targets.push(['postgres', pg]);

describe.each(targets)('contrato da camada de dados: %s', (_n, make) => {
  let data: DataLayer;
  let close: () => Promise<void>;
  beforeAll(async () => { ({ data, close } = await make()); });
  afterAll(async () => { await close(); });

  const first = async (q: string) => (await data.searchProducers(q)).items[0]!;

  describe('busca', () => {
    it('acha por nome sem acento, em qualquer ordem, e informa o total', async () => {
      const r = await data.searchProducers('exemplo maria', { limit: 3 });
      expect(r.total).toBeGreaterThan(1);
      expect(r.items.length).toBeLessThanOrEqual(3);
      expect(r.items.every((i) => i.name.includes('MARIA'))).toBe(true);
    });
    it('acha por código inteiro e por prefixo', async () => {
      expect((await data.searchProducers('1200000001')).items[0]?.name).toBe('MARIA DAS DORES EXEMPLO');
      expect((await data.searchProducers('12001')).total).toBeGreaterThan(5);
    });
    it('acha pelo código curto do fornecedor', async () => {
      expect((await data.searchProducers('120000')).items[0]?.code).toBe('1200000001');
    });
    it('curinga digitado não vira curinga', async () => {
      expect((await data.searchProducers('%%')).total).toBe(0);
      expect((await data.searchProducers('m_ria')).total).toBe(0);
    });
    it('consulta curta não busca; página além do fim mantém o total', async () => {
      expect(await data.searchProducers('a')).toEqual({ items: [], total: 0 });
      const all = await data.searchProducers('exemplo');
      const past = await data.searchProducers('exemplo', { offset: 1000 });
      expect(past.items).toEqual([]);
      expect(past.total).toBe(all.total);
    });
    it('lista paginada soma o total', async () => {
      const l = await data.listProducers({ limit: 10 });
      expect(l.total).toBe(29);
      expect(l.items).toHaveLength(10);
    });
  });

  describe('ficha', () => {
    it('guarda as duas coordenadas do mesmo código, sem escolher', async () => {
      const p = await data.getProducer((await first('1200000001')).id);
      expect(p?.locations).toHaveLength(2);
      expect(p?.locations.every((l) => l.valid)).toBe(true);
    });
    it('coordenada inválida fica marcada e não é corrigida', async () => {
      const p = await data.getProducer((await first('JOAO COORDENADA INVALIDA')).id);
      expect(p?.locations).toEqual([{ lat: -310.5, lon: -37.1, valid: false }]);
    });
    it('traz supervisores, região e campos tipados; sem CPF', async () => {
      const p = await data.getProducer((await first('1200000001')).id);
      expect(p?.regionCode).toBe('900');
      expect(p?.fieldSupervisor?.name).toBe('SUPERVISOR CAMPO EXEMPLO');
      expect(p?.qualitySupervisor?.name).toBe('SUPERVISORA QUALIDADE EXEMPLO');
      expect(typeof p?.tankCapacityL).toBe('number');
      expect(p?.lastServiceKind).toBe('Coleta');
      expect(JSON.stringify(p)).not.toMatch(/\b\d{11}\b/);
    });
    it('id inexistente ou malformado dá null', async () => {
      expect(await data.getProducer('00000000-0000-0000-0000-000000000000')).toBeNull();
      expect(await data.getProducer("x'; drop table producers; --")).toBeNull();
    });
    it('estatística conta quem não tem coordenada válida', async () => {
      const s = await data.stats();
      expect(s.producers).toBe(29);
      expect(s.producersWithoutValidLocation).toBe(1);
      expect(s.dataAsOf).toBeTruthy();
    });
  });

  describe('usuários e PIN', () => {
    it('cria, acha, autoriza e revoga', async () => {
      const tg = 7_000_000_000 + Math.floor(Math.random() * 1e6); // acima de 32 bits de propósito
      const u = await data.createUser({ telegramId: tg, displayName: 'Teste A', role: 'consulta', status: 'pendente' });
      expect((await data.getUserByTelegramId(tg))?.id).toBe(u.id);
      expect((await data.setUserStatus(u.id, 'ativo', 'admin'))?.role).toBe('admin');
      expect(await data.hasAdmin()).toBe(true);
      expect((await data.setUserStatus(u.id, 'revogado'))?.status).toBe('revogado');
      expect(await data.getUserByTelegramId(tg + 1)).toBeNull();
    });
    it('guarda e devolve o estado do PIN; revogar derruba a sessão', async () => {
      const u = await data.createUser({ telegramId: 7_100_000_001, displayName: 'Teste B', role: 'consulta', status: 'ativo' });
      expect(await data.getPinState(u.id)).toEqual({ failedAttempts: 0 });
      const exp = Date.now() + 60_000;
      await data.savePinState(u.id, { pinHash: 'h', pendingHash: 'p', sessionExpiresAt: exp, failedAttempts: 2, lockedUntil: exp, resumeQuery: 'maria' });
      expect(await data.getPinState(u.id)).toEqual({ pinHash: 'h', pendingHash: 'p', sessionExpiresAt: exp, failedAttempts: 2, lockedUntil: exp, resumeQuery: 'maria' });
      await data.setUserStatus(u.id, 'revogado');
      expect((await data.getPinState(u.id)).sessionExpiresAt).toBeUndefined();
    });
  });

  describe('webhook e botões', () => {
    it('update só é tratado uma vez', async () => {
      const id = 9_000_000_000 + Math.floor(Math.random() * 1e6);
      expect(await data.claimUpdate(id)).toBe(true);
      expect(await data.claimUpdate(id)).toBe(false);
      await data.finishUpdate(id);
      expect(await data.claimUpdate(id)).toBe(false);
    });
    it('botão só vale para o dono e dentro do prazo', async () => {
      const a = await data.createUser({ telegramId: 7_200_000_001, displayName: 'A', role: 'consulta', status: 'ativo' });
      const b = await data.createUser({ telegramId: 7_200_000_002, displayName: 'B', role: 'consulta', status: 'ativo' });
      const t = await data.createCallbackToken({ userId: a.id, action: 'ficha', payload: { id: 'x' }, expiresAt: Date.now() + 60_000 });
      expect((await data.getCallbackToken(t, a.id))?.payload).toEqual({ id: 'x' });
      expect(await data.getCallbackToken(t, b.id)).toBeNull();
      const old = await data.createCallbackToken({ userId: a.id, action: 'ficha', payload: {}, expiresAt: Date.now() - 1000 });
      expect(await data.getCallbackToken(old, a.id)).toBeNull();
    });
    it('conta buscas recentes por usuário', async () => {
      const u = await data.createUser({ telegramId: 7_300_000_001, displayName: 'C', role: 'consulta', status: 'ativo' });
      await data.logSearch(u.id, 'maria', 3);
      await data.logSearch(u.id, 'jose', 1);
      expect(await data.countRecentSearches(u.id, Date.now() - 60_000)).toBe(2);
      expect(await data.countRecentSearches(u.id, Date.now() + 60_000)).toBe(0);
    });
  });

  describe('painel: link de uso único e sessão', () => {
    it('o link entra uma vez só e vence', async () => {
      const u = await data.createUser({ telegramId: 7_400_000_001, displayName: 'D', role: 'admin', status: 'ativo' });
      const link = await data.createLoginToken(u.id, 60_000);
      expect((await data.consumeLoginToken(link))?.id).toBe(u.id);
      expect(await data.consumeLoginToken(link)).toBeNull();
      const velho = await data.createLoginToken(u.id, -1000);
      expect(await data.consumeLoginToken(velho)).toBeNull();
      expect(await data.consumeLoginToken('inventado1234')).toBeNull();
    });
    it('usuário revogado não usa o link nem a sessão', async () => {
      const u = await data.createUser({ telegramId: 7_400_000_002, displayName: 'E', role: 'consulta', status: 'ativo' });
      const s = await data.createPanelSession(u.id, 60_000);
      expect((await data.getPanelSession(s.token))?.id).toBe(u.id);
      const link = await data.createLoginToken(u.id, 60_000);
      await data.setUserStatus(u.id, 'revogado');
      expect(await data.getPanelSession(s.token)).toBeNull();
      expect(await data.consumeLoginToken(link)).toBeNull();
    });
    it('sessão vencida ou apagada não vale', async () => {
      const u = await data.createUser({ telegramId: 7_400_000_003, displayName: 'F', role: 'consulta', status: 'ativo' });
      const vencida = await data.createPanelSession(u.id, -1000);
      expect(await data.getPanelSession(vencida.token)).toBeNull();
      const s = await data.createPanelSession(u.id, 60_000);
      await data.deletePanelSession(s.token);
      expect(await data.getPanelSession(s.token)).toBeNull();
      expect(await data.getPanelSession('x')).toBeNull();
    });
  });

  it('auditoria grava sem erro', async () => {
    await expect(data.audit(null, 'teste.acao', 'app_users', 'abc', { k: 1 })).resolves.toBeUndefined();
  });

  it('auditoria: lista do mais recente ao mais antigo, com quem fez, filtro por grupo e página', async () => {
    const u = await data.createUser({ telegramId: 7_500_000_001, displayName: 'Auditor G', role: 'admin', status: 'ativo' });
    await data.audit(u.id, 'zzaud.primeiro', 'app_users', u.id, { n: 1 });
    await data.audit(u.id, 'zzaud.segundo', 'app_users', u.id);
    await data.audit(null, 'zzaud.sistema');
    await data.audit(null, 'zzaudio.outro'); // não pode entrar no grupo "zzaud"
    const g = await data.listAudit({ prefix: 'zzaud' });
    expect(g.total).toBe(3);
    expect(g.items.map((e) => e.action)).toEqual(['zzaud.sistema', 'zzaud.segundo', 'zzaud.primeiro']);
    expect(g.items[1]).toMatchObject({ actorName: 'Auditor G', entity: 'app_users', entityId: u.id });
    expect(g.items[0]?.actorName).toBeUndefined();
    expect(g.items[2]?.meta).toEqual({ n: 1 });
    expect((await data.listAudit({ prefix: 'zzaud', limit: 1, offset: 2 })).items[0]?.action).toBe('zzaud.primeiro');
  });
  it('configurações: grava, lê, ignora o inválido e audita a mudança', async () => {
    const u = await data.createUser({ telegramId: 7_500_000_003, displayName: 'G3', role: 'admin', status: 'ativo' });
    await data.saveSettings(u.id, { 'busca.pagina': 11, 'pin.erros_max': 999 as never });
    const s = await data.getSettings();
    expect(s['busca.pagina']).toBe(11);
    expect(s['pin.erros_max']).not.toBe(999);
    await data.saveSettings(u.id, { 'busca.pagina': 8 }); // volta ao padrão
    expect((await data.getSettings())['busca.pagina']).toBe(8);
    const a = await data.listAudit({ prefix: 'config', limit: 2 });
    expect(a.items[0]?.action).toBe('config.salvar');
    expect(a.items[1]?.meta).toMatchObject({ 'busca.pagina': expect.stringContaining('→ 11') });
  });
  it('endPanelSessions derruba todas as sessões do usuário', async () => {
    const u = await data.createUser({ telegramId: 7_500_000_002, displayName: 'G2', role: 'consulta', status: 'ativo' });
    const s1 = await data.createPanelSession(u.id, 60_000);
    const s2 = await data.createPanelSession(u.id, 60_000);
    await data.endPanelSessions(u.id);
    expect(await data.getPanelSession(s1.token)).toBeNull();
    expect(await data.getPanelSession(s2.token)).toBeNull();
  });
});

describe.skipIf(!url)('importador (postgres)', () => {
  it('não duplica o mesmo arquivo, respeita a lista de apagados e guarda o retrato do lote', async () => {
    const { data, close } = await pg();
    const sql = postgres(url!, { max: 2, prepare: false, onnotice: () => {} });
    try {
      const [b] = await sql`select count(*)::int as n from producer_versions`;
      expect(b!.n).toBe(29);
      await sql`insert into producer_erasures (code) values ('1200000001')`;
      const r = await applyProducers(sql, producers, { filename: 'segundo', sha256: 'f'.repeat(64), sizeBytes: 1, fileCount: 1, dataAsOf: new Date() });
      expect(r.skippedErased).toBe(2); // o código aparece em dois arquivos
      expect(r.created).toBe(0);
      await expect(applyProducers(sql, producers, { filename: 'terceiro', sha256: 'f'.repeat(64), sizeBytes: 1, fileCount: 1, dataAsOf: new Date() })).rejects.toThrow(/já foi aplicado/);
      expect((await data.searchProducers('1200000001')).total).toBe(1); // o já existente continua (apagar é a função hob_erase_producer)
    } finally {
      await sql.end();
      await close();
    }
  });
});

describe.each(targets)('painel: um link por vez e limpeza (%s)', (_n, make) => {
  it('pedir outro link invalida o anterior', async () => {
    const { data, close } = await make();
    try {
      const u = await data.createUser({ telegramId: 7_500_000_001, displayName: 'G', role: 'consulta', status: 'ativo' });
      const a = await data.createLoginToken(u.id, 60_000);
      const b = await data.createLoginToken(u.id, 60_000);
      expect(await data.consumeLoginToken(a)).toBeNull();
      expect((await data.consumeLoginToken(b))?.id).toBe(u.id);
    } finally { await close(); }
  });
  it('limpeza apaga o vencido e mantém o válido', async () => {
    const { data, close } = await make();
    try {
      const u = await data.createUser({ telegramId: 7_500_000_002, displayName: 'H', role: 'consulta', status: 'ativo' });
      const velha = await data.createPanelSession(u.id, -1000);
      const boa = await data.createPanelSession(u.id, 60_000);
      const r = await data.cleanup();
      expect(r.sessions).toBeGreaterThanOrEqual(1);
      expect(await data.getPanelSession(velha.token)).toBeNull();
      expect((await data.getPanelSession(boa.token))?.id).toBe(u.id);
    } finally { await close(); }
  });
});

describe.each(targets)('contrato da camada de dados, rotas: %s', (_n, make) => {
  let data: DataLayer;
  let close: () => Promise<void>;
  beforeAll(async () => { ({ data, close } = await make()); });
  afterAll(async () => { await close(); });
  const first = async (q: string) => (await data.searchProducers(q)).items[0]!;

    it('lista as rotas vigentes em ordem, com contagens, e busca por código ou rótulo', async () => {
      const all = await data.listRoutes();
      expect(all.total).toBe(3);
      expect(all.items.map((r) => r.label)).toEqual(['55901 D', '55902 D', '55903 R']);
      expect(all.items[1]).toMatchObject({ stopCount: 8, producerCount: 5, supportCount: 3, distanceKm: 51.2 });
      expect((await data.listRoutes({ q: '55903 r' })).items.map((r) => r.label)).toEqual(['55903 R']);
      expect((await data.listRoutes({ q: '5590', limit: 2 })).items).toHaveLength(2);
      expect((await data.listRoutes({ q: '5590', limit: 2, offset: 2 })).items).toHaveLength(1);
      expect((await data.listRoutes({ q: '%' })).total).toBe(0);
      expect((await data.listRoutes({ q: '99999' })).total).toBe(0);
    });
    it('mostra as paradas na ordem e liga o produtor cadastrado', async () => {
      const r = (await data.listRoutes({ q: '55901' })).items[0]!;
      const d = (await data.getRoute(r.id))!;
      expect(d.stops.map((s) => s.seq)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(d.stops[0]).toMatchObject({ kind: 'apoio', code: 'LAT-TST', name: 'LATICINIO TESTE', supportKind: 'laticinio' });
      expect(d.stops[1]).toMatchObject({ kind: 'produtor', code: '1200000001', name: 'MARIA DAS DORES EXEMPLO' });
      expect(d.stops[1]!.producerId).toBeTruthy();
      expect(d.stops[1]!.coord).toMatchObject({ valid: true });
    });
    it('apoio com latitude inválida aparece, marcado inválido', async () => {
      const r = (await data.listRoutes({ q: '55902' })).items[0]!;
      const balsa = (await data.getRoute(r.id))!.stops.find((s) => s.name === 'BALSA TESTE')!;
      expect(balsa.coord).toEqual({ lat: -310.5, lon: -37.52, valid: false });
    });
    it('rota inexistente ou id malformado dá null', async () => {
      expect(await data.getRoute('nao-existe')).toBeNull();
      expect(await data.getRouteKml('nao-existe')).toBeNull();
      expect(await data.getRoute('00000000-0000-0000-0000-000000000000')).toBeNull();
    });
    it('o produtor sabe em quais rotas está', async () => {
      const maria = await first('1200000001');
      expect((await data.getProducerRoutes(maria.id)).map((x) => `${x.label}#${x.seq}`)).toEqual(['55901 D#2', '55903 R#2']);
      // cada rota traz o id para o link do painel
      for (const r of await data.getProducerRoutes(maria.id)) expect((await data.getRoute(r.routeId!))?.label).toBe(r.label);
    });
    it('produtores perto de um ponto: do mais perto ao mais longe, cada um uma vez, dentro do raio', async () => {
      // a casa da Maria (1200000001); ela tem uma segunda coordenada a ~12 km dali
      const near = await data.producersNear(-10.1306733, -37.5840883, { radiusM: 100 });
      expect(near.map((p) => p.code)).toEqual(['1200000001']);
      expect(near[0]!.distanceM).toBeLessThan(2);
      const wide = await data.producersNear(-10.1306733, -37.5840883, { radiusM: 50_000, limit: 50 });
      expect(new Set(wide.map((p) => p.id)).size).toBe(wide.length); // ninguém repetido
      expect(wide.length).toBeGreaterThan(1);
      expect(wide.map((p) => p.distanceM)).toEqual([...wide.map((p) => p.distanceM)].sort((a, b) => a - b));
      expect(wide[0]!.code).toBe('1200000001');
      expect((await data.producersNear(-10.1306733, -37.5840883, { radiusM: 50_000, limit: 2 })).length).toBe(2);
      // longe de tudo, e entradas inválidas
      expect(await data.producersNear(40, 10, { radiusM: 5000 })).toEqual([]);
      for (const [a, b] of [[NaN, 0], [95, 0], [0, 200]] as const) expect(await data.producersNear(a, b)).toEqual([]);
    });
    it('busca ponto de apoio por tipo, nome e código; todas as palavras precisam bater', async () => {
      const names = async (q: string) => (await data.searchSupportPoints(q)).items.map((p) => p.name);
      expect(await names('balsa')).toEqual(['BALSA TESTE']);
      expect(await names('Laticínios')).toEqual(['LATICINIO TESTE']);
      expect(await names('lat-tst')).toEqual(['LATICINIO TESTE']);
      expect((await data.searchSupportPoints('lavador')).items[0]).toMatchObject({ kind: 'lavador', valid: true });
      expect(await names('balsa laticinio')).toEqual([]);
      for (const q of ['', ' ', 'xyz', "%' or 1=1 --", '_', '\\']) expect((await data.searchSupportPoints(q)).total, q).toBe(0);
      expect((await data.searchSupportPoints('balsa')).items[0]).toMatchObject({ kind: 'balsa', valid: false });
    });
    it('busca de apoio pagina e o total fica certo além do fim', async () => {
      const all = await data.searchSupportPoints('teste');
      expect(all.total).toBe(2); // LATICINIO TESTE e BALSA TESTE
      const p2 = await data.searchSupportPoints('teste', { limit: 1, offset: 1 });
      expect(p2.items).toHaveLength(1);
      expect(p2.total).toBe(all.total);
      expect(await data.searchSupportPoints('teste', { limit: 1, offset: 99 })).toEqual({ items: [], total: all.total });
    });
    it('o download traz o trecho da rota dentro de um KML válido', async () => {
      const r = (await data.listRoutes({ q: '55903' })).items[0]!;
      const kml = (await data.getRouteKml(r.id))!;
      expect(kml.filename).toBe('rota-55903-R.kml');
      expect(parseRoutesKml(kml.xml).routes[0]!.kmlSha256).toBe(parseRoutesKml(ROUTES_FIXTURE).routes[2]!.kmlSha256);
    });
    it('traz o trajeto da rota (lat/lon) e some quando tem ponto inválido', async () => {
      const r = (await data.listRoutes({ q: '55901' })).items[0]!;
      const d = (await data.getRoute(r.id))!;
      expect(d.track).toHaveLength(7);
      expect(d.track![0]).toEqual({ lat: -10.2, lon: -37.5, valid: true });
      expect(d.track![1]).toEqual({ lat: -10.1306733, lon: -37.5840883, valid: true });
    });
    it('histórico de versões traz ao menos a vigente, com as contagens da rota', async () => {
      const r = (await data.listRoutes({ q: '55901' })).items[0]!;
      const v = await data.listRouteVersions(r.id);
      expect(v.length).toBeGreaterThanOrEqual(1);
      expect(v[0]).toMatchObject({ current: true, stopCount: r.stopCount, producerCount: r.producerCount, supportCount: r.supportCount });
      expect(await data.listRouteVersions('nao-existe')).toEqual([]);
    });
    it('lista as coordenadas válidas de produtores para o mapa geral', async () => {
      const expected = new Set(producers.flatMap((p) => (p.location.valid ? [`${p.code}|${p.location.lat}|${p.location.lon}`] : [])));
      const pts = await data.listMapPoints();
      expect(pts).toHaveLength(expected.size);
      expect(new Set(pts.map((x) => `${x.code}|${x.lat}|${x.lon}`))).toEqual(expected);
      expect(pts.filter((x) => x.code === '1200000001')).toHaveLength(2);   // as duas coordenadas, sem escolher
      expect(pts.some((x) => x.code === '1299990001')).toBe(false);         // latitude inválida fica fora
    });
    it('conta as rotas nas estatísticas', async () => {
      expect((await data.stats()).routes).toBe(3);
    });
});
