// Leitura do KML de rotas do SmartQuestion: um arquivo com várias rotas, uma pasta (Folder) por
// rota. Dentro de cada pasta há o "Trajeto Planejado" (uma linha) e os "Pontos Planejados"
// (Placemarks na ordem de visita: apoio, produtores…, apoio).
//
// Duas garantias que o resto do sistema usa:
// - o trecho de cada rota é guardado como veio (para o download fiel), por isso as pastas são
//   recortadas do texto original e não reescritas a partir do objeto lido;
// - nenhuma coordenada é corrigida: fora da faixa vira aviso e fica marcada como inválida.
import { createHash } from 'node:crypto';
import type { Coord, ParseIssue, RouteInput, RouteStopInput, SupportKind } from '../data/types';
import { parseBrDateTime, parseNumber } from './description';
import { parseCoordinates, parseProducerName } from './producer';
import { assertSafeXml } from './safe';
import { kmlParser } from './xml';

export interface RoutesKmlResult {
  routes: RouteInput[];
  issues: ParseIssue[];
}

type Obj = Record<string, unknown>;

// ---------------------------------------------------------------------------
// Recorte das pastas no texto original
// ---------------------------------------------------------------------------

interface Span {
  start: number;
  end: number;
  /** fim da tag de abertura (início do conteúdo) */
  open: number;
}

// CDATA e comentário são pulados: um "<Folder" dentro deles não é pasta.
const TOKEN = /<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->|<(\/?)Folder(?=[\s>/])[^>]*>/g;

export function folderSpans(xml: string): Span[] {
  const spans: Span[] = [];
  const stack: { start: number; open: number }[] = [];
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(xml); m; m = TOKEN.exec(xml)) {
    if (m[0].startsWith('<!')) continue; // CDATA ou comentário
    if (m[0].endsWith('/>')) continue; // <Folder/> vazia
    if (m[1] === '/') {
      const top = stack.pop();
      if (!top) throw new Error('KML mal formado: </Folder> sem abertura');
      spans.push({ start: top.start, end: m.index + m[0].length, open: top.open });
    } else {
      stack.push({ start: m.index, open: m.index + m[0].length });
    }
  }
  if (stack.length) throw new Error('KML mal formado: <Folder> sem fechamento');
  return spans.sort((a, b) => a.start - b.start);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_m, e: string) => ENTITIES[e]!);

/** Nome da própria pasta (o primeiro <name> antes de qualquer pasta filha). */
function folderName(xml: string, s: Span): string | null {
  const head = xml.slice(s.open, Math.min(s.end, s.open + 2000));
  const name = /<name>\s*(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<]*))\s*<\/name>/.exec(head);
  if (!name) return null;
  const child = head.search(/<Folder[\s>/]/);
  if (child >= 0 && child < name.index) return null;
  return decode((name[1] ?? name[2] ?? '').trim());
}

// ---------------------------------------------------------------------------
// Nome da pasta da rota: "55001 D - 55001 D - 04/12/2026 16:42 - Sem dt. fim"
// ---------------------------------------------------------------------------

const ROUTE_NAME = /^(\d{3,8})\s*([A-Za-z])?\s*(?:-|$)/;
const DATE = /\d{2}\/\d{2}\/\d{4}(?:\s+\d{2}:\d{2}(?::\d{2})?)?/g;

export function parseRouteFolderName(name: string): { code: string; suffix: string; plannedAt?: string; endedAt?: string } | null {
  const m = ROUTE_NAME.exec(name);
  if (!m || !m[1]) return null;
  const dates = name.match(DATE) ?? [];
  const plannedAt = parseBrDateTime(dates[0]);
  const endedAt = parseBrDateTime(dates[1]);
  return {
    code: m[1],
    suffix: (m[2] ?? '').toUpperCase(),
    ...(plannedAt ? { plannedAt } : {}),
    ...(endedAt ? { endedAt } : {}),
  };
}

// ---------------------------------------------------------------------------
// Conteúdo da pasta
// ---------------------------------------------------------------------------

interface Found {
  path: string[];
  pm: Obj;
}

function walk(folder: Obj, path: string[], out: Found[]): void {
  for (const pm of (folder.Placemark as Obj[] | undefined) ?? []) out.push({ path, pm });
  for (const sub of (folder.Folder as Obj[] | undefined) ?? []) {
    walk(sub, [...path, typeof sub.name === 'string' ? sub.name : ''], out);
  }
}

const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const geomCoords = (pm: Obj, key: 'Point' | 'LineString'): string | undefined => text((pm[key] as Obj | undefined)?.coordinates);

/** Se alguma pasta se chama "…Planejad…", só ela vale (o export pode trazer também o realizado). */
function preferPlanned(items: Found[]): Found[] {
  const planned = items.filter((f) => f.path.some((p) => /planejad/i.test(p)));
  return planned.length ? planned : items;
}

export function parseLine(raw: string | undefined): Coord[] {
  if (!raw) return [];
  const out: Coord[] = [];
  for (const tuple of raw.trim().split(/\s+/)) {
    const c = parseCoordinates(tuple);
    if (c) out.push(c);
  }
  return out;
}

export function parseDistanceKm(desc: string | undefined): number | undefined {
  if (!desc) return undefined;
  const plain = desc.replace(/<[^>]*>/g, ' ');
  const NUM = String.raw`(\d{1,3}(?:\.\d{3})+,\d+|\d+(?:[.,]\d+)?)`;
  const m = new RegExp(`${NUM}\\s*km\\b`, 'i').exec(plain) ?? new RegExp(`dist[aâ]ncia\\D{0,20}${NUM}`, 'i').exec(plain);
  const n = parseNumber(m?.[1]);
  return n !== undefined && n >= 0 ? Math.round(n * 10) / 10 : undefined;
}

export function supportKind(raw: string): SupportKind {
  // "1993 - NOME": código curto de números = produtor responsável por outros (coleta agregada)
  if (/^\s*\d{1,5}\s+-\s+\S/.test(raw)) return 'agregada';
  const n = raw.toUpperCase();
  if (/(^|[^A-Z])LAT([^A-Z]|$)|LATIC/.test(n)) return 'laticinio';
  if (/LVD|LAVADOR/.test(n)) return 'lavador';
  // código com sufixo -TRP ("TRV- NSG"): travessia, tratada como balsa
  if (/BALSA/.test(n) || /^[A-Z]{2,5}\d{2,4}-TRP\b/.test(n)) return 'balsa';
  if (/GARAGEM/.test(n) || /^[A-Z]{2,5}\d{2,4}-GAR\b/.test(n)) return 'garagem';
  return 'apoio';
}

/** "LAT-XX - NOME DO LATICÍNIO" → código "LAT-XX" e nome; "NSG001-LVD" é código e nome. */
export function splitSupportName(raw: string): { code?: string; name: string } {
  const parts = raw.split(/\s+-\s+/);
  const left = parts[0]?.trim() ?? '';
  if (parts.length >= 2 && left && !/\s/.test(left) && left.length <= 24) {
    return { code: left, name: parts.slice(1).join(' - ').trim() };
  }
  if (/^[A-Z0-9]+-[A-Z0-9]+$/i.test(raw.trim())) return { code: raw.trim(), name: raw.trim() };
  return { name: raw.trim() };
}

function routeFromFolder(xml: string, s: Span, name: string, issues: ParseIssue[]): RouteInput | null {
  const meta = parseRouteFolderName(name);
  if (!meta) return null;
  const label = meta.suffix ? `${meta.code} ${meta.suffix}` : meta.code;
  // o CPF que vem nas descrições dos produtores nunca é guardado nem entregue no download
  const kmlXml = stripCpf(xml.slice(s.start, s.end)).xml;
  const tree = kmlParser.parse(kmlXml) as { Folder?: Obj[] };
  const root = tree.Folder?.[0];
  if (!root) throw new Error(`KML da rota ${label} não pôde ser lido`);

  const all: Found[] = [];
  walk(root, [], all);

  // paradas, na ordem do arquivo
  const points = preferPlanned(all.filter((f) => geomCoords(f.pm, 'Point') !== undefined));
  const stops: RouteStopInput[] = [];
  for (const { pm } of points) {
    const nameRaw = (text(pm.name) ?? '').trim();
    const coord = parseCoordinates(geomCoords(pm, 'Point'));
    const seq = stops.length + 1;
    const producer = parseProducerName(nameRaw);
    if (!coord) {
      issues.push({ severity: 'aviso', code: 'COORD_ILEGIVEL', ref: label, message: `Parada ${seq} da rota ${label} sem coordenada legível (${nameRaw || 'sem nome'}). Gravada sem localização.` });
    }
    if (producer) {
      stops.push({ seq, kind: 'produtor', nameRaw, code: producer.code, name: producer.name, coord });
    } else {
      const sp = splitSupportName(nameRaw || 'SEM NOME');
      if (supportKind(nameRaw) === 'agregada') {
        issues.push({ severity: 'info', code: 'COLETA_AGREGADA', ref: label, message: `Parada ${seq} da rota ${label} é de coleta agregada (produtor responsável por outros), código ${nameRaw.split(/\s+-\s+/)[0]}. Fica na rota como parada, fora da lista de pontos de apoio.` });
      }
      stops.push({ seq, kind: 'apoio', nameRaw, ...(sp.code ? { code: sp.code } : {}), name: sp.name, supportKind: supportKind(nameRaw), coord });
    }
  }
  if (!stops.length) issues.push({ severity: 'aviso', code: 'ROTA_SEM_PARADAS', ref: label, message: `A rota ${label} não tem paradas no arquivo.` });

  // trajeto: a linha "planejada" se houver, senão a primeira
  const lines = all.filter((f) => geomCoords(f.pm, 'LineString') !== undefined);
  const lineFound = preferPlanned(lines)[0];
  const track = lineFound ? parseLine(geomCoords(lineFound.pm, 'LineString')) : [];
  const distanceKm = parseDistanceKm(text(lineFound?.pm.description));
  if (!lineFound) issues.push({ severity: 'info', code: 'TRAJETO_AUSENTE', ref: label, message: `A rota ${label} não traz o trajeto planejado.` });
  else if (distanceKm === undefined) issues.push({ severity: 'info', code: 'DISTANCIA_AUSENTE', ref: label, message: `A rota ${label} não informa a distância.` });

  return {
    code: meta.code,
    suffix: meta.suffix,
    label,
    folderName: name,
    ...(meta.plannedAt ? { plannedAt: meta.plannedAt } : {}),
    ...(meta.endedAt ? { endedAt: meta.endedAt } : {}),
    ...(distanceKm !== undefined ? { distanceKm } : {}),
    ...(track.length ? { track } : {}),
    stops,
    kmlXml,
    kmlSha256: createHash('sha256').update(kmlXml, 'utf8').digest('hex'),
  };
}

/** Avisos de coordenada fora da faixa: um por apoio ou produtor, não um por ocorrência. */
function invalidCoordIssues(routes: RouteInput[]): ParseIssue[] {
  const seen = new Map<string, { ref: string; label: string; n: number; coord: Coord }>();
  for (const r of routes) {
    for (const st of r.stops) {
      if (!st.coord || st.coord.valid) continue;
      const key = `${st.kind}:${st.kind === 'produtor' ? st.code : st.nameRaw}:${st.coord.lat},${st.coord.lon}`;
      const cur = seen.get(key);
      if (cur) cur.n += 1;
      else seen.set(key, { ref: st.kind === 'produtor' ? (st.code ?? st.nameRaw) : st.nameRaw, label: st.kind === 'produtor' ? 'Produtor' : 'Apoio', n: 1, coord: st.coord });
    }
  }
  return [...seen.values()].map((v) => ({
    severity: 'aviso' as const,
    code: 'LAT_INVALIDA',
    ref: v.ref,
    message: `${v.label} ${v.ref} com coordenada fora da faixa (lat ${v.coord.lat}, lon ${v.coord.lon}), em ${v.n} parada(s). Gravada como veio e ignorada no mapa e na busca por proximidade.`,
  }));
}

/**
 * Lê um ou mais KML de rotas. Rotas repetidas (mesmo código e sufixo) ficam com a de data de
 * planejamento mais recente; a outra é descartada com aviso.
 */
export function parseRoutesKml(xmls: string | string[]): RoutesKmlResult {
  const issues: ParseIssue[] = [];
  const byLabel = new Map<string, RouteInput>();
  for (const xml of Array.isArray(xmls) ? xmls : [xmls]) {
    assertSafeXml(xml);
    const spans = folderSpans(xml);
    let skipUntil = -1;
    for (const s of spans) {
      if (s.start < skipUntil) continue; // dentro de uma rota já lida
      const name = folderName(xml, s);
      if (name === null || !ROUTE_NAME.test(name)) continue;
      const route = routeFromFolder(xml, s, name, issues);
      if (!route) continue;
      skipUntil = s.end;
      const prev = byLabel.get(route.label);
      if (prev) {
        const keepNew = (route.plannedAt ?? '') > (prev.plannedAt ?? '');
        issues.push({ severity: 'aviso', code: 'ROTA_DUPLICADA', ref: route.label, message: `A rota ${route.label} aparece mais de uma vez no envio. Ficou a de planejamento mais recente.` });
        if (keepNew) byLabel.set(route.label, route);
      } else byLabel.set(route.label, route);
    }
  }
  const routes = [...byLabel.values()];
  issues.push(...invalidCoordIssues(routes));
  return { routes, issues };
}

// ---------------------------------------------------------------------------
// KML para download e limpeza (LGPD)
// ---------------------------------------------------------------------------

/** Embrulha o trecho guardado num <kml> válido. O conteúdo da rota não muda. */
export function wrapRouteKml(folderXml: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document>\n${folderXml}\n</Document>\n</kml>\n`;
}

/** Tira do KML os Placemarks dos produtores apagados a pedido do titular. */
export function scrubProducers(xml: string, codes: ReadonlySet<string>): { xml: string; removed: number } {
  if (!codes.size) return { xml, removed: 0 };
  let removed = 0;
  const out = xml.replace(/<Placemark\b[\s\S]*?<\/Placemark>\s*/g, (pm) => {
    const name = /<name>\s*(?:<!\[CDATA\[)?\s*(\d{6,12})\s*-/.exec(pm)?.[1];
    if (name && codes.has(name)) {
      removed += 1;
      return '';
    }
    return pm;
  });
  return { xml: out, removed };
}

export interface GeoPoint { lat: number; lon: number }
const NEAR = 1e-6; // ~0,1 m: o trajeto é gravado com a mesma coordenada da parada

export const nearAny = (lat: number, lon: number, pts: readonly GeoPoint[]) =>
  pts.some((p) => Math.abs(p.lat - lat) <= NEAR && Math.abs(p.lon - lon) <= NEAR);

/**
 * Tira do(s) LineString do KML os vértices que coincidem com a casa de um produtor apagado:
 * o trajeto planejado passa por ela e a coordenada não pode sobrar ali. O resto do caminho fica.
 */
export function scrubTrackPoints(xml: string, pts: readonly GeoPoint[]): { xml: string; removed: number } {
  if (!pts.length) return { xml, removed: 0 };
  let removed = 0;
  const out = xml.replace(/<LineString\b[\s\S]*?<\/LineString>/g, (ls) =>
    ls.replace(/(<coordinates>)([\s\S]*?)(<\/coordinates>)/g, (_m, a: string, body: string, b: string) => {
      const keep = body.trim().split(/\s+/).filter((tok) => {
        const [lon, lat] = tok.split(',').map(Number);
        if (lon !== undefined && lat !== undefined && Number.isFinite(lon) && Number.isFinite(lat) && nearAny(lat, lon, pts)) {
          removed += 1;
          return false;
        }
        return true;
      });
      return `${a}${keep.join(' ')}${b}`;
    }),
  );
  return { xml: out, removed };
}

const CPF_IN_TEXT = /(CPF\s*:\s*)(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})/g;

/** Troca o número depois de "CPF:" por "removido" (LGPD: o sistema não precisa dele e não o guarda). */
export function stripCpf(xml: string): { xml: string; removed: number } {
  let removed = 0;
  const out = xml.replace(CPF_IN_TEXT, (_m, label: string) => {
    removed += 1;
    return `${label}removido`;
  });
  return { xml: out, removed };
}
