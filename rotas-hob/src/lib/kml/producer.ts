import type { Coord, ProducerInput, Supervisor } from '../data/types';
import {
  parseBool,
  parseBrDateTime,
  parseCodeLike,
  parseDescription,
  parseNumber,
} from './description';
import { assertSafeXml } from './safe';
import { kmlParser as parser } from './xml';

/** KML grava "lon,lat,alt". Devolve lat/lon na ordem certa e se estão na faixa. */
export function parseCoordinates(raw: string | undefined): Coord | null {
  if (!raw) return null;
  const first = raw.trim().split(/\s+/)[0];
  if (!first) return null;
  const [lonS, latS] = first.split(',');
  const lon = Number(lonS);
  const lat = Number(latS);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  const valid = lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
  return { lat, lon, valid };
}

export interface RawPlacemark {
  name: string;
  description: string;
  point?: string;
  line?: string;
}

/** Percorre Document/Folder em qualquer profundidade e junta os Placemark. */
export function collectPlacemarks(xml: string): RawPlacemark[] {
  assertSafeXml(xml);
  const doc = parser.parse(xml) as Record<string, unknown>;
  const out: RawPlacemark[] = [];
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    const n = node as Record<string, unknown>;
    const pms = n.Placemark as Record<string, unknown>[] | undefined;
    if (Array.isArray(pms)) {
      for (const p of pms) {
        const point = (p.Point as Record<string, unknown> | undefined)?.coordinates;
        const line = (p.LineString as Record<string, unknown> | undefined)?.coordinates;
        out.push({
          name: typeof p.name === 'string' ? p.name.trim() : '',
          description: typeof p.description === 'string' ? p.description : '',
          point: typeof point === 'string' ? point : undefined,
          line: typeof line === 'string' ? line : undefined,
        });
      }
    }
    for (const key of ['kml', 'Document', 'Folder']) {
      const child = n[key];
      if (Array.isArray(child)) child.forEach(walk);
      else walk(child);
    }
  };
  walk(doc);
  return out;
}

const NAME_RE = /^(\d{6,12})\s*-\s*(.+)$/;

/** "1200000001 - NOME" → código e nome; null se o texto não segue o formato. */
export function parseProducerName(raw: string): { code: string; name: string } | null {
  const m = NAME_RE.exec(raw.trim());
  if (!m || !m[1] || !m[2]) return null;
  return { code: m[1], name: m[2].trim().replace(/\s{2,}/g, ' ') };
}

function supervisor(
  f: Record<string, string>,
  desc: string,
  code: string,
  login: string,
): Supervisor | undefined {
  const name = f[desc]?.trim();
  if (!name) return undefined;
  const c = f[code]?.trim();
  const l = f[login]?.trim();
  return { name, ...(c ? { code: c } : {}), ...(l ? { login: l } : {}) };
}

/** Atributos que viram colunas próprias; o resto vai para attrs. CPF NUNCA entra. */
const CONSUMED = new Set([
  'Código Fornecedor', 'Capacidade do tanque', 'Volume médio', 'Volume planejado',
  'Código da Região', 'Descrição da Região', 'Código da sub-região', 'Descrição da sub-região',
  'Código sup. qualidade', 'Descrição sup. de qualidade', 'Usuário sup. de qualidade',
  'Código Sup. De Campo', 'Descrição sup. de campo', 'Usuário sup. de campo',
  'Data do último atendimento', 'Último atendimento', 'Possui Chave?',
  'Formulário LGPD respondido?', 'Nome do fornecedor SAP',
]);
const NEVER_STORE = new Set(['CPF']);

/** Converte o Placemark de um produtor. Devolve null se o nome não é "CÓDIGO - NOME". */
export function producerFromPlacemark(pm: RawPlacemark): ProducerInput | null {
  const m = NAME_RE.exec(pm.name);
  if (!m || !m[1] || !m[2]) return null;
  const coord = parseCoordinates(pm.point);
  if (!coord) return null;
  const d = parseDescription(pm.description);
  const f = d.fields;

  // Rótulo-livre: endereço (antes do 1º campo com rótulo), depois cidade e tipo no fim.
  const before = d.bare.filter((b) => d.firstKeyedIndex < 0 || b.index < d.firstKeyedIndex);
  const after = d.bare.filter((b) => d.firstKeyedIndex >= 0 && b.index > d.firstKeyedIndex);
  const address = before[0]?.text;
  const collectionKind = after.length ? after[after.length - 1]?.text : undefined;
  const city = after.length > 1 ? after[after.length - 2]?.text : undefined;

  const last = f['Último atendimento'];
  const lastKind = last?.split('\n')[0]?.trim() || undefined;
  const liters = /Volume coletado:\s*([\d.,]+)/.exec(last ?? '')?.[1];

  const attrs: Record<string, string> = {};
  for (const [k, v] of Object.entries(f)) {
    if (NEVER_STORE.has(k) || CONSUMED.has(k) || v === '') continue;
    attrs[k] = v;
  }

  const p: ProducerInput = {
    code: m[1],
    name: m[2].trim().replace(/\s{2,}/g, ' '),
    attrs,
    location: coord,
    supplierCode: parseCodeLike(f['Código Fornecedor']),
    address,
    city,
    collectionKind,
    regionCode: parseCodeLike(f['Código da Região']),
    regionName: f['Descrição da Região'] || undefined,
    subregionCode: parseCodeLike(f['Código da sub-região']),
    subregionName: f['Descrição da sub-região'] || undefined,
    fieldSupervisor: supervisor(f, 'Descrição sup. de campo', 'Código Sup. De Campo', 'Usuário sup. de campo'),
    qualitySupervisor: supervisor(f, 'Descrição sup. de qualidade', 'Código sup. qualidade', 'Usuário sup. de qualidade'),
    tankCapacityL: parseNumber(f['Capacidade do tanque']),
    avgVolumeL: parseNumber(f['Volume médio']),
    plannedVolumeL: parseNumber(f['Volume planejado']),
    lastServiceAt: parseBrDateTime(f['Data do último atendimento']),
    lastServiceKind: lastKind,
    lastServiceLiters: parseNumber(liters),
    hasKey: parseBool(f['Possui Chave?']),
    lgpdFormAnswered: parseBool(f['Formulário LGPD respondido?']),
  };
  return p;
}

export interface ProducerKmlResult {
  producers: ProducerInput[];
  skipped: { name: string; reason: string }[];
}

export function parseProducerKml(xml: string): ProducerKmlResult {
  const producers: ProducerInput[] = [];
  const skipped: ProducerKmlResult['skipped'] = [];
  for (const pm of collectPlacemarks(xml)) {
    if (!pm.point) continue; // o Document também pode ter linhas e pastas
    const p = producerFromPlacemark(pm);
    if (p) producers.push(p);
    else skipped.push({ name: pm.name, reason: 'nome fora do formato "CÓDIGO - NOME" ou coordenada ilegível' });
  }
  return { producers, skipped };
}
