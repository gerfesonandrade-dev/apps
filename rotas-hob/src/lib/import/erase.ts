// Apagar um produtor a pedido do titular (LGPD). Tudo numa transação:
//  1. a função do banco remove o produtor (e, em cascata, coordenadas e retratos), anonimiza as
//     paradas ligadas a ele, marca os KML de rota para reescrita e põe o código na lista de bloqueio;
//  2. anonimiza também as paradas que ficaram sem ligação (o produtor não existia quando a rota
//     foi importada) e apaga dos registros de conferência o que mostrava nome e coordenada dele;
//  3. reescreve já os KML de rota guardados, sem o ponto dele (o download não pode devolver o dado).
import type postgres from 'postgres';
import { nearAny, scrubProducers, scrubTrackPoints, stripCpf, type GeoPoint } from '../kml/routes';

type Sql = postgres.Sql;
type Row = Record<string, any>;

export class EraseError extends Error {
  constructor(message: string, readonly code: 'nao_encontrado' | 'confirmacao') {
    super(message);
    this.name = 'EraseError';
  }
}

const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/**
 * Reescreve os KML de rota marcados (`needs_scrub`) sem os produtores apagados e, com `homes`,
 * sem os vértices do trajeto que passam pela casa deles (KML guardado e coluna `track`).
 * Devolve quantos reescreveu.
 */
export async function scrubPendingRoutes(sql: Sql, homes: readonly GeoPoint[] = []): Promise<number> {
  const erased = new Set<string>((await sql<Row[]>`select code from producer_erasures`).map((r) => r.code));
  const rows = await sql<Row[]>`select id, kml_xml, extensions.st_astext(track) as wkt from route_versions
    where needs_scrub or kml_xml ~ 'CPF\\s*:\\s*[0-9]' for update`;
  for (const r of rows) {
    const { xml: noPm } = scrubProducers(stripCpf(r.kml_xml).xml, erased);
    const { xml } = scrubTrackPoints(noPm, homes);
    let wkt: string | null = r.wkt ?? null;
    if (wkt && homes.length) {
      const pts = /^LINESTRING\((.*)\)$/.exec(wkt)?.[1]?.split(',').map((p: string) => p.trim().split(/\s+/).map(Number)) ?? [];
      const kept = pts.filter(([lon, lat]: number[]) => !nearAny(lat!, lon!, homes));
      wkt = kept.length >= 2 ? `LINESTRING(${kept.map(([lon, lat]: number[]) => `${lon} ${lat}`).join(',')})` : null;
    }
    // o kml_sha256 continua o do arquivo original: é com ele que "mesmo arquivo de novo" é reconhecido
    await sql`update route_versions set kml_xml = ${xml}, needs_scrub = false,
      track = case when ${wkt}::text is null then null else extensions.st_geogfromtext(${wkt}::text) end
      where id = ${r.id}`;
  }
  return rows.length;
}

/**
 * `confirmCode` precisa ser o código do produtor, digitado por quem apaga (evita o clique sem querer).
 * Devolve o hash curto que ficou na auditoria (o código e o nome nunca vão para lá).
 */
export async function eraseProducer(sql: Sql, producerId: string, actorId: string | null, confirmCode: string): Promise<void> {
  if (!isUuid(producerId)) throw new EraseError('Produtor não encontrado.', 'nao_encontrado');
  await sql.begin(async (tx) => {
    const [p] = await tx<Row[]>`select code, name from producers where id = ${producerId} for update`;
    if (!p) throw new EraseError('Produtor não encontrado.', 'nao_encontrado');
    if (confirmCode.trim() !== p.code) throw new EraseError('O código digitado não confere.', 'confirmacao');
    const code: string = p.code;

    // onde ele mora, para tirar o ponto do trajeto antes que a função do banco apague as coordenadas
    const homes: GeoPoint[] = (await tx<Row[]>`
      select lat, lon from producer_locations where producer_id = ${producerId}
      union select lat, lon from route_stops where producer_id = ${producerId} and lat is not null
      union select lat, lon from route_stops
        where kind = 'produtor' and producer_id is null and lat is not null and name_raw ~* ${'^\\s*' + code + '\\s*-'}`)
      .map((r) => ({ lat: Number(r.lat), lon: Number(r.lon) }));

    await tx`select hob_erase_producer(${producerId}, ${actorId})`;

    // paradas sem ligação cujo nome começa pelo código (produtor que ainda não existia na importação)
    const loose = await tx<Row[]>`
      update route_stops set name_raw = 'REMOVIDO', lat = null, lon = null
      where kind = 'produtor' and producer_id is null and name_raw ~* ${'^\\s*' + code + '\\s*-'}
      returning route_version_id`;
    if (loose.length) {
      await tx`update route_versions set needs_scrub = true where id in ${tx([...new Set(loose.map((r) => r.route_version_id as string))])}`;
    }

    // conferências antigas mostravam nome e coordenada dele
    await tx`delete from import_changes where entity in ('produtor','coordenada') and ref = ${code}`;
    await tx`delete from import_issues where ref = ${code}`;
    // buscas digitadas (o log guarda o texto por até 90 dias)
    await tx`delete from search_log where query ilike ${'%' + code + '%'} or query ilike ${'%' + String(p.name).replace(/[\\%_]/g, (c) => '\\' + c) + '%'}`;

    await scrubPendingRoutes(tx as unknown as Sql, homes);
  });
}
