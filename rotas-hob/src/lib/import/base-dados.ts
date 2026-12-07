import { strFromU8, unzipSync } from 'fflate';

/**
 * Planilha "Coleta / NaoColeta / PreColeta - Base de Dados" do SmartQuestion (.xlsm ou .xlsx).
 * Roda no navegador (o arquivo real tem ~4,5 MB, acima do limite de envio) e no servidor.
 * - Nunca executa macro: só o XML das planilhas é descompactado (vbaProject.bin nem é aberto).
 * - Litros = "Volume 1" + "Volume 2": a coluna "Volume" é fórmula e vem zerada no arquivo salvo.
 * - Observações livres, nome do motorista e coordenadas de endereço de pessoa não são lidos.
 */

export type MovimentoType = 'coleta' | 'pre coleta' | 'nao coleta';

export interface MovimentoRecord {
  /** N° Atendimento (só dígitos). Lançamento manual, de número curto, vira AAAAMMDD + número com 6 dígitos. */
  id: string;
  /** Cod Produtor: 10 dígitos; 3 a 4 dígitos = coleta agregada */
  code: string;
  type: MovimentoType;
  /** "2026-12-05 08:10:00", horário da Bahia como no arquivo */
  start: string;
  end: string;
  route?: string;
  center?: string;
  liters?: number;
  temperature?: number;
  compartment?: string;
  reason?: string;
  trip?: string;
  carrierCode?: string;
  alarm?: string;
  xExec?: number;
  yExec?: number;
  xReg?: number;
  yReg?: number;
}

export interface BaseDadosResult {
  records: MovimentoRecord[];
  rows: number;
  skipped: number;
  dateMin: string;
  dateMax: string;
  warnings: string[];
}

export class BaseDadosError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BaseDadosError';
  }
}

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_SHEET_BYTES = 160 * 1024 * 1024;
export const MAX_ROWS = 250_000;
export const MAX_RECORDS = 250_000;

const TYPES: Record<string, MovimentoType> = { CL: 'coleta', PC: 'pre coleta', NC: 'nao coleta' };
const SHEET_NAME = 'base de dados';

/** Remove acentos, caixa e pontuação: "N° Atendimento" → "n atendimento". */
export const norm = (s: string): string =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
    }
    return ENTITIES[e.toLowerCase()] ?? '';
  });

function assertSafe(xml: string): void {
  if (/<!DOCTYPE/i.test(xml.slice(0, 4096))) throw new BaseDadosError('A planilha tem uma declaração XML não permitida.');
}

/** Textos de `<t>` dentro de um trecho, sem o furigana (`<rPh>`). */
function textOf(fragment: string): string {
  const clean = fragment.replace(/<rPh[\s\S]*?<\/rPh>/g, '');
  let out = '';
  for (const m of clean.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += unescapeXml(m[1] ?? '');
  return out;
}

function sharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  assertSafe(xml);
  const out: string[] = [];
  for (const m of xml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)) out.push(textOf(m[1] ?? ''));
  return out;
}

function sheetPathFor(workbook: string, rels: string): string {
  assertSafe(workbook);
  let rid: string | undefined;
  for (const m of workbook.matchAll(/<sheet\s([^>]*?)\/?>/g)) {
    const attrs = m[1] ?? '';
    const name = /\bname="([^"]*)"/.exec(attrs)?.[1];
    if (name !== undefined && norm(unescapeXml(name)) === SHEET_NAME) {
      rid = /\br:id="([^"]*)"/.exec(attrs)?.[1] ?? /\bid="([^"]*)"/.exec(attrs)?.[1];
      break;
    }
  }
  if (!rid) throw new BaseDadosError('A planilha não tem a aba "Base de Dados". Gere o relatório Coleta / NaoColeta / PreColeta - Base de Dados.');
  for (const m of rels.matchAll(/<Relationship\s([^>]*?)\/?>/g)) {
    const attrs = m[1] ?? '';
    if (/\bId="([^"]*)"/.exec(attrs)?.[1] === rid) {
      const target = (/\bTarget="([^"]*)"/.exec(attrs)?.[1] ?? '').replace(/^\//, '');
      return target.startsWith('xl/') ? target : `xl/${target}`;
    }
  }
  throw new BaseDadosError('A aba Base de Dados não foi encontrada.');
}

const colIndex = (letters: string): number => {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

function rowCells(row: string, strings: string[]): Map<number, string> {
  const out = new Map<number, string>();
  for (const m of row.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = m[1] ?? '';
    const ref = /\br="([A-Z]{1,3})\d+"/.exec(attrs)?.[1];
    const body = m[2];
    if (!ref || body === undefined) continue;
    const type = /\bt="([^"]*)"/.exec(attrs)?.[1] ?? '';
    let value: string | undefined;
    const v = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body);
    const inline = /<is(?:\s[^>]*)?>([\s\S]*?)<\/is>/.exec(body);
    if (v) value = unescapeXml(v[1] ?? '');
    else if (inline) value = textOf(inline[1] ?? '');
    if (value === undefined || type === 'e') continue;
    if (type === 's') value = strings[Number(value)] ?? '';
    out.set(colIndex(ref), value);
  }
  return out;
}

type Cols = Partial<Record<
  'id' | 'type' | 'code' | 'route' | 'start' | 'end' | 'trip' | 'carrierCode' | 'center' | 'liters' | 'liters2' | 'temperature' |
  'compartment' | 'reasonPc' | 'reasonNc' | 'alarm' | 'xExec' | 'yExec' | 'xReg' | 'yReg', number>>;

const HEADER: Record<keyof Cols, string> = {
  id: 'n atendimento', type: 'tipo', code: 'cod produtor', route: 'rota', start: 'data coleta', end: 'data fim', trip: 'viagem',
  carrierCode: 'cod transp', center: 'centro', liters: 'volume 1', liters2: 'volume 2', temperature: 'temperatura',
  compartment: 'compartimento', reasonPc: 'justificativa pc', reasonNc: 'justificativa nc', alarm: 'alarme',
  xExec: 'x executado', yExec: 'y executado', xReg: 'x cadastro', yReg: 'y cadastro',
};

function headerMap(cells: Map<number, string>): Cols | null {
  const by = new Map<string, number>();
  for (const [i, text] of cells) {
    const k = norm(text);
    if (k && !by.has(k)) by.set(k, i); // repetidos (há duas colunas "1"): vale a primeira
  }
  if (!by.has(HEADER.id) || !by.has(HEADER.type) || !by.has(HEADER.code)) return null;
  const out: Cols = {};
  for (const key of Object.keys(HEADER) as (keyof Cols)[]) {
    const i = by.get(HEADER[key]);
    if (i !== undefined) out[key] = i;
  }
  return out;
}

const num = (v: string | undefined): number | undefined => {
  let t = (v ?? '').trim();
  if (!t) return undefined;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.'); // 1.234,5 (texto pt-BR)
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
};
const text = (v: string | undefined, max = 200): string => (v ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const digits = (v: string | undefined): string => {
  const t = (v ?? '').trim();
  if (!t) return '';
  const n = Number(t);
  if (Number.isFinite(n) && /^[\d.eE+]+$/.test(t) && Number.isInteger(n)) return String(n); // "3571001545.0", "3.571001545E9"
  return t.replace(/\D+/g, '');
};

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
function fmtDate(v: string | undefined, date1904: boolean): string {
  const t = (v ?? '').trim();
  if (!t) return '';
  const n = Number(t);
  if (Number.isFinite(n) && /^[\d.]+$/.test(t)) {
    const serial = n + (date1904 ? 1462 : 0);
    if (serial < 20000 || serial > 80000) return '';
    const d = new Date(Math.round((serial - 25569) * 86400) * 1000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})/.exec(t);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]} ${iso[4]}:${iso[5]}:${iso[6]}`;
  const br = /^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(t);
  if (br) return `${br[3]}-${br[2]}-${br[1]} ${pad(Number(br[4] ?? 0))}:${pad(Number(br[5] ?? 0))}:${pad(Number(br[6] ?? 0))}`;
  return '';
}

function toRecord(cells: Map<number, string>, c: Cols, date1904: boolean): MovimentoRecord | null {
  const get = (k: keyof Cols) => (c[k] === undefined ? undefined : cells.get(c[k]!));
  const kind = (get('type') ?? '').trim().toUpperCase();
  const type = TYPES[kind];
  if (!type) return null;
  let id = digits(get('id'));
  const code = digits(get('code'));
  const start = fmtDate(get('start'), date1904);
  if (!id || !code || !start) return null;
  // lançamento manual: o número é curto (ex. "222") e se repete entre dias; a chave passa a ser dia + número
  if (id.length < 6) id = `${start.slice(0, 10).replace(/-/g, '')}${id.padStart(6, '0')}`;
  const rec: MovimentoRecord = { id, code, type, start, end: fmtDate(get('end'), date1904) || start };
  const route = text(get('route'), 40); if (route) rec.route = route;
  const center = text(get('center'), 10); if (center) rec.center = center;
  if (type === 'coleta') {
    const l1 = num(get('liters')); const l2 = num(get('liters2'));
    if (l1 !== undefined || l2 !== undefined) {
      const total = (l1 ?? 0) + (l2 ?? 0);
      if (total >= 0 && total <= 100_000) rec.liters = Math.round(total * 10) / 10;
    }
    const t = num(get('temperature')); if (t !== undefined && t > -30 && t < 80) rec.temperature = t;
    const comp = text(get('compartment'), 20); if (comp) rec.compartment = comp;
  } else {
    const reason = text(get(kind === 'PC' ? 'reasonPc' : 'reasonNc'), 200); if (reason) rec.reason = reason;
  }
  const trip = digits(get('trip')); if (trip) rec.trip = trip;
  const carrier = digits(get('carrierCode')); if (carrier) rec.carrierCode = carrier;
  const alarm = text(get('alarm'), 200); if (alarm) rec.alarm = alarm;
  for (const k of ['xExec', 'yExec', 'xReg', 'yReg'] as const) {
    const n = num(get(k)); if (n !== undefined && n !== 0) rec[k] = n;
  }
  return rec;
}

/** Lê a planilha. Lança BaseDadosError com mensagem pronta para o usuário. */
export function parseBaseDados(bytes: Uint8Array): BaseDadosResult {
  if (bytes.length < 100 || bytes.length > MAX_FILE_BYTES) throw new BaseDadosError('Envie uma planilha de até 15 MB.');
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new BaseDadosError('O arquivo não é uma planilha do Excel (.xlsm ou .xlsx).');
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml'].includes(f.name) && f.originalSize < 40 * 1024 * 1024 });
  } catch {
    throw new BaseDadosError('O arquivo está corrompido ou não é uma planilha do Excel.');
  }
  const wb = files['xl/workbook.xml']; const rels = files['xl/_rels/workbook.xml.rels'];
  if (!wb || !rels) throw new BaseDadosError('O arquivo não é uma planilha do Excel.');
  const workbook = strFromU8(wb);
  const sheetPath = sheetPathFor(workbook, strFromU8(rels));
  const date1904 = /<workbookPr\b[^>]*\bdate1904="(?:1|true)"/.test(workbook);
  const strings = sharedStrings(files['xl/sharedStrings.xml'] ? strFromU8(files['xl/sharedStrings.xml']) : undefined);

  let sheetBytes: Uint8Array | undefined;
  try {
    sheetBytes = unzipSync(bytes, { filter: (f) => f.name === sheetPath && f.originalSize <= MAX_SHEET_BYTES })[sheetPath];
  } catch {
    throw new BaseDadosError('O arquivo está corrompido ou não é uma planilha do Excel.');
  }
  if (!sheetBytes) throw new BaseDadosError('A aba Base de Dados não foi encontrada ou é grande demais.');
  const xml = strFromU8(sheetBytes);
  assertSafe(xml);

  let cols: Cols | null = null;
  const records: MovimentoRecord[] = [];
  let rows = 0; let skipped = 0; let min = ''; let max = '';
  for (let pos = 0; ;) {
    const open = xml.indexOf('<row', pos);
    if (open < 0) break;
    const gt = xml.indexOf('>', open);
    if (gt < 0) break;
    if (xml[gt - 1] === '/') { pos = gt + 1; continue; } // <row .../> vazia
    const close = xml.indexOf('</row>', gt);
    if (close < 0) break;
    pos = close + 6;
    if (++rows > MAX_ROWS) throw new BaseDadosError('Linhas demais na planilha.');
    const cells = rowCells(xml.slice(gt + 1, close), strings);
    if (cols === null) { cols = headerMap(cells); continue; }
    const rec = toRecord(cells, cols, date1904);
    if (!rec) { skipped += 1; continue; }
    records.push(rec);
    if (!min || rec.start < min) min = rec.start;
    if (!max || rec.start > max) max = rec.start;
  }
  if (cols === null) throw new BaseDadosError('Não achei o cabeçalho da Base de Dados (N° Atendimento, Tipo, Cod Produtor…).');
  const warnings: string[] = [];
  if (cols.liters === undefined) warnings.push('Coluna "Volume 1" ausente: os litros não foram importados.');
  if (cols.reasonPc === undefined) warnings.push('Coluna "Justificativa PC" ausente: o motivo das pré coletas não foi importado.');
  if (cols.reasonNc === undefined) warnings.push('Coluna "Justificativa NC" ausente: o motivo das não coletas não foi importado.');
  if (!records.length) throw new BaseDadosError('A Base de Dados não tem nenhum atendimento.');
  return { records, rows, skipped, dateMin: min, dateMax: max, warnings };
}

// ---- validação no servidor: o navegador manda os registros já lidos; nada disso é confiado ----

const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const isNum = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const DATE_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const validDate = (s: string): boolean => DATE_RE.test(s) && !Number.isNaN(Date.parse(s.replace(' ', 'T') + 'Z')) && s >= '2000-01-01' && s <= '2100-01-01';

/** Um registro vindo de fora → registro limpo, ou null se algo não confere. */
export function cleanRecord(raw: unknown): MovimentoRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isStr(r.id, 15) || !/^\d{6,15}$/.test(r.id)) return null;
  if (!isStr(r.code, 12) || !/^\d{1,12}$/.test(r.code)) return null;
  if (r.type !== 'coleta' && r.type !== 'pre coleta' && r.type !== 'nao coleta') return null;
  if (!isStr(r.start, 19) || !validDate(r.start)) return null;
  const end = isStr(r.end, 19) && validDate(r.end) ? r.end : r.start;
  const out: MovimentoRecord = { id: r.id, code: r.code, type: r.type, start: r.start, end };
  const str = (k: 'route' | 'center' | 'compartment' | 'reason' | 'alarm', max: number) => {
    const v = r[k];
    if (isStr(v, max * 2) && v.trim()) out[k] = v.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  };
  str('route', 40); str('center', 10); str('compartment', 20); str('alarm', 200);
  if (out.type !== 'coleta') str('reason', 200);
  for (const k of ['trip', 'carrierCode'] as const) {
    const v = r[k]; if (isStr(v, 15) && /^\d{1,15}$/.test(v)) out[k] = v;
  }
  if (out.type === 'coleta') {
    if (isNum(r.liters, 0, 100_000)) out.liters = Math.round(r.liters * 10) / 10;
    if (isNum(r.temperature, -30, 80)) out.temperature = r.temperature;
  }
  for (const k of ['xExec', 'xReg'] as const) if (isNum(r[k], -180, 180) && r[k] !== 0) out[k] = r[k] as number;
  for (const k of ['yExec', 'yReg'] as const) if (isNum(r[k], -90, 90) && r[k] !== 0) out[k] = r[k] as number;
  return out;
}
