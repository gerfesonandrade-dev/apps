import type postgres from 'postgres';
import { nearAny, scrubProducers, scrubTrackPoints } from '../kml/routes';
import type { ParseIssue, RouteInput } from '../data/types';

type Sql = postgres.Sql;
type Row = Record<string, any>;

const key = (lat: number | string, lon: number | string) => `${Number(lat)},${Number(lon)}`;

export interface ChangeRow {
  entity: 'rota' | 'apoio' | 'coordenada' | 'produtor';
  ref: string;
  change: 'novo' | 'alterado' | 'ausente_no_envio';
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

export interface RoutesPlan {
  summary: {
    routes: number;
    novas: number;
    alteradas: number;
    iguais: number;
    ausentes: number;
    paradas: number;
    produtoresForaDaBase: number;
    coordenadasNovas: number;
    apoiosNovos: number;
    paradasDeApagados: number;
  };
  issues: ParseIssue[];
  changes: ChangeRow[];
}

/** Quantas linhas de import_changes de coordenada/apoio o lote guarda (a contagem total vai no resumo). */
const MAX_DETAIL_CHANGES = 200;

/**
 * Compara o envio com o que está vigente. Só lê: nada é gravado. É o que o administrador vê
 * antes de aplicar, e o apply usa as mesmas regras (versão igual = sem mudança).
 */
export async function planRoutes(sql: Sql, routes: RouteInput[]): Promise<RoutesPlan> {
  const issues: ParseIssue[] = [];
  const changes: ChangeRow[] = [];

  const current = new Map<string, string>(
    (await sql<Row[]>`
      select r.label, rv.kml_sha256 from routes r
      join route_versions rv on rv.route_id = r.id and rv.is_current
      where r.active`).map((r) => [r.label as string, r.kml_sha256 as string]),
  );
  const inFile = new Set(routes.map((r) => r.label));
  let novas = 0, alteradas = 0, iguais = 0;
  for (const r of routes) {
    const prev = current.get(r.label);
    if (prev === undefined) {
      novas += 1;
      changes.push({ entity: 'rota', ref: r.label, change: 'novo', after: { paradas: r.stops.length, distanciaKm: r.distanceKm ?? null, planejadaEm: r.plannedAt ?? null } });
    } else if (prev !== r.kmlSha256) {
      alteradas += 1;
      changes.push({ entity: 'rota', ref: r.label, change: 'alterado', after: { paradas: r.stops.length, distanciaKm: r.distanceKm ?? null, planejadaEm: r.plannedAt ?? null } });
    } else iguais += 1;
  }
  const ausentes = [...current.keys()].filter((l) => !inFile.has(l)).sort();
  for (const label of ausentes) changes.push({ entity: 'rota', ref: label, change: 'ausente_no_envio' });
  if (ausentes.length) {
    issues.push({ severity: 'info', code: 'ROTAS_AUSENTES', message: `${ausentes.length} rota(s) vigente(s) não estão neste envio e continuam como estão. Nada é apagado ao aplicar.` });
  }

  // produtores: quais existem, quais foram apagados a pedido, e coordenadas novas
  const codes = [...new Set(routes.flatMap((r) => r.stops.filter((s) => s.kind === 'produtor' && s.code).map((s) => s.code!)))];
  const known = new Set<string>();
  const knownLoc = new Set<string>();
  if (codes.length) {
    for (const r of await sql<Row[]>`select code from producers where code in ${sql(codes)}`) known.add(r.code);
    for (const r of await sql<Row[]>`
      select p.code, l.lat, l.lon from producer_locations l join producers p on p.id = l.producer_id
      where p.code in ${sql(codes)}`) knownLoc.add(`${r.code}|${key(r.lat, r.lon)}`);
  }
  const erased = new Set<string>((await sql<Row[]>`select code from producer_erasures`).map((r) => r.code));

  const unknown = new Set<string>();
  const newLoc = new Set<string>();
  let paradasDeApagados = 0;
  for (const r of routes) {
    const missing = new Set<string>();
    for (const s of r.stops) {
      if (s.kind !== 'produtor' || !s.code) continue;
      if (erased.has(s.code)) { paradasDeApagados += 1; continue; }
      if (!known.has(s.code)) { missing.add(s.code); unknown.add(s.code); continue; }
      if (s.coord) {
        const k = `${s.code}|${key(s.coord.lat, s.coord.lon)}`;
        if (!knownLoc.has(k)) newLoc.add(k);
      }
    }
    if (missing.size) {
      const list = [...missing];
      const shown = list.slice(0, 5).join(', ');
      issues.push({
        severity: 'aviso', code: 'PRODUTOR_FORA_DA_BASE', ref: r.label,
        message: `Rota ${r.label}: ${missing.size} produtor(es) ainda não cadastrado(s) (${shown}${list.length > 5 ? ` e mais ${list.length - 5}` : ''}). A parada fica na rota, sem ficha. Importe os produtores primeiro para ligar as duas coisas.`,
      });
    }
    // trajeto com ponto fora da faixa não vira linha no mapa
    if (r.track && r.track.some((c) => !c.valid)) {
      issues.push({ severity: 'aviso', code: 'TRAJETO_INVALIDO', ref: r.label, message: `Rota ${r.label}: o trajeto tem ponto fora da faixa de coordenadas e não será desenhado no mapa.` });
    }
  }
  if (paradasDeApagados) {
    issues.push({ severity: 'info', code: 'APAGADO_LGPD', message: `${paradasDeApagados} parada(s) de produtor(es) apagado(s) a pedido do titular serão tiradas do KML guardado.` });
  }
  if (newLoc.size) {
    const pct = known.size ? Math.round((newLoc.size / known.size) * 100) : 0;
    issues.push({
      severity: pct >= 20 ? 'aviso' : 'info', code: 'COORDENADAS_NOVAS',
      message: `${newLoc.size} coordenada(s) de produtores cadastrados são diferentes das que já existem e serão somadas (nenhuma é escolhida ou corrigida).${pct >= 20 ? ' É uma parte grande da base: confira se o arquivo de rotas arredonda as coordenadas de outro jeito.' : ''}`,
    });
    for (const k of [...newLoc].slice(0, MAX_DETAIL_CHANGES)) {
      const [code, coord] = k.split('|') as [string, string];
      const [lat, lon] = coord.split(',').map(Number);
      changes.push({ entity: 'coordenada', ref: code, change: 'novo', after: { lat, lon } });
    }
  }

  // apoios novos
  const apoios = new Map<string, { name: string; lat: number; lon: number }>();
  for (const r of routes) for (const s of r.stops) {
    if (s.kind === 'apoio' && s.supportKind !== 'agregada' && s.coord) apoios.set(`${s.name}|${key(s.coord.lat, s.coord.lon)}`, { name: s.name, lat: s.coord.lat, lon: s.coord.lon });
  }
  let apoiosNovos = 0;
  if (apoios.size) {
    const have = new Set((await sql<Row[]>`select name, lat, lon from support_points`).map((r) => `${r.name}|${key(r.lat, r.lon)}`));
    for (const [k, a] of apoios) {
      if (have.has(k)) continue;
      apoiosNovos += 1;
      if (apoiosNovos <= MAX_DETAIL_CHANGES) changes.push({ entity: 'apoio', ref: a.name, change: 'novo', after: { lat: a.lat, lon: a.lon } });
    }
  }

  return {
    summary: {
      routes: routes.length, novas, alteradas, iguais, ausentes: ausentes.length,
      paradas: routes.reduce((n, r) => n + r.stops.length, 0),
      produtoresForaDaBase: unknown.size, coordenadasNovas: newLoc.size, apoiosNovos, paradasDeApagados,
    },
    issues,
    changes,
  };
}

export interface RoutesApplyResult {
  novas: number;
  alteradas: number;
  iguais: number;
  paradas: number;
  coordenadasNovas: number;
  apoiosNovos: number;
}

/**
 * Aplica as rotas dentro da transação do chamador (tx):
 * - cada rota ganha uma versão (route_versions) e passa a ser a vigente; versões antigas ficam;
 * - mesmo conteúdo (hash) que a vigente = nada muda;
 * - coordenadas de produtores cadastrados entram como "rota_kml", somadas às que já existem;
 * - produtor apagado a pedido do titular não volta: a parada é anonimizada e o KML guardado
 *   perde o Placemark dele.
 */
export async function applyRoutes(tx: Sql, batchId: string, routes: RouteInput[]): Promise<RoutesApplyResult> {
  const res: RoutesApplyResult = { novas: 0, alteradas: 0, iguais: 0, paradas: 0, coordenadasNovas: 0, apoiosNovos: 0 };
  const erased = new Set<string>((await tx<Row[]>`select code from producer_erasures`).map((r) => r.code));
  const codes = [...new Set(routes.flatMap((r) => r.stops.filter((s) => s.kind === 'produtor' && s.code).map((s) => s.code!)))];
  const producerId = new Map<string, string>();
  if (codes.length) for (const r of await tx<Row[]>`select id, code from producers where code in ${tx(codes)}`) producerId.set(r.code, r.id);

  const supportIds = new Map<string, string>();
  const supportId = async (s: { name: string; code?: string; supportKind?: string; coord: { lat: number; lon: number } }) => {
    const k = `${s.name}|${key(s.coord.lat, s.coord.lon)}`;
    const hit = supportIds.get(k);
    if (hit) return hit;
    const [row] = await tx<Row[]>`
      insert into support_points (code, name, kind, lat, lon, batch_id)
      values (${s.code ?? null}, ${s.name}, ${s.supportKind ?? 'apoio'}, ${s.coord.lat}, ${s.coord.lon}, ${batchId})
      on conflict (name, lat, lon) do update set active = true,
        code = coalesce(excluded.code, support_points.code), kind = excluded.kind
      returning id, (xmax = 0) as inserted`;
    if (row!.inserted) res.apoiosNovos += 1;
    supportIds.set(k, row!.id);
    return row!.id as string;
  };

  const newLocations = new Set<string>();
  for (const r of routes) {
    const [route] = await tx<Row[]>`
      insert into routes (code, suffix) values (${r.code}, ${r.suffix})
      on conflict (code, suffix) do update set active = true returning id`;
    const routeId: string = route!.id;
    const [cur] = await tx<Row[]>`select id, kml_sha256 from route_versions where route_id = ${routeId} and is_current`;
    if (cur?.kml_sha256 === r.kmlSha256) { res.iguais += 1; continue; }

    const [same] = await tx<Row[]>`select id from route_versions where route_id = ${routeId} and kml_sha256 = ${r.kmlSha256}`;
    if (same) {
      // o mesmo conteúdo já foi importado antes e hoje não é o vigente: volta a valer
      await tx`select hob_set_current_route_version(${same.id})`;
      res.alteradas += 1;
      continue;
    }

    const scrub = scrubProducers(r.kmlXml, erased);
    // o trajeto passa pela casa do produtor apagado: o vértice sai do KML guardado e da linha
    const erasedPts = r.stops.filter((s) => s.kind === 'produtor' && s.code && erased.has(s.code) && s.coord).map((s) => s.coord!);
    if (erasedPts.length) scrub.xml = scrubTrackPoints(scrub.xml, erasedPts).xml;
    const trackPts = r.track && erasedPts.length ? r.track.filter((c) => !nearAny(c.lat, c.lon, erasedPts)) : r.track;
    const validTrack = trackPts && trackPts.length >= 2 && trackPts.every((c) => c.valid) ? trackPts : null;
    const wkt = validTrack ? `LINESTRING(${validTrack.map((c) => `${c.lon} ${c.lat}`).join(',')})` : null;
    const [ver] = await tx<Row[]>`
      insert into route_versions (route_id, batch_id, planned_at, ended_at, distance_km, track, kml_xml, kml_sha256, needs_scrub)
      values (${routeId}, ${batchId}, ${r.plannedAt ? new Date(r.plannedAt) : null}, ${r.endedAt ? new Date(r.endedAt) : null},
        ${r.distanceKm ?? null},
        case when ${wkt}::text is null then null else extensions.st_geogfromtext(${wkt}::text) end,
        ${scrub.xml}, ${r.kmlSha256}, false)
      returning id`;
    const versionId: string = ver!.id;

    const rows: Record<string, unknown>[] = [];
    for (const s of r.stops) {
      const isErased = s.kind === 'produtor' && !!s.code && erased.has(s.code);
      const pid = s.kind === 'produtor' && s.code && !isErased ? (producerId.get(s.code) ?? null) : null;
      const spid = s.kind === 'apoio' && s.supportKind !== 'agregada' && s.coord ? await supportId({ name: s.name, ...(s.code ? { code: s.code } : {}), ...(s.supportKind ? { supportKind: s.supportKind } : {}), coord: s.coord }) : null;
      rows.push({
        route_version_id: versionId, seq: s.seq, kind: s.kind,
        producer_id: pid, support_point_id: spid,
        name_raw: isErased ? 'PRODUTOR REMOVIDO' : s.nameRaw,
        lat: isErased ? null : (s.coord?.lat ?? null), lon: isErased ? null : (s.coord?.lon ?? null),
      });
      if (pid && s.coord) {
        const [loc] = await tx<Row[]>`
          insert into producer_locations (producer_id, lat, lon, source, batch_id)
          values (${pid}, ${s.coord.lat}, ${s.coord.lon}, 'rota_kml', ${batchId})
          on conflict (producer_id, lat, lon) do nothing returning id`;
        if (loc) newLocations.add(`${pid}|${key(s.coord.lat, s.coord.lon)}`);
      }
    }
    if (rows.length) await tx`insert into route_stops ${tx(rows, 'route_version_id', 'seq', 'kind', 'producer_id', 'support_point_id', 'name_raw', 'lat', 'lon')}`;
    res.paradas += rows.length;

    await tx`select hob_set_current_route_version(${versionId})`;
    if (cur) res.alteradas += 1;
    else res.novas += 1;
  }
  res.coordenadasNovas = newLocations.size;
  return res;
}
