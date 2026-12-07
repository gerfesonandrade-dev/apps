import type { ProducerInput, Supervisor } from '../data/types';
import { parseCsv, toCsv } from '../csv/parse';

/**
 * Cadastro de produtores exportado do SAP (CSV, ~100 colunas). Só entra o que o bot e o painel usam;
 * CPF, RG, e-mail, telefone, data de nascimento, inscrição estadual, observações e o resto dos dados
 * pessoais e financeiros NUNCA são lidos para o banco, e o arquivo guardado até a conferência já
 * vem sem essas colunas (ver `sanitizeProducerCsv`).
 */

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Colunas lidas, pelo nome normalizado. As que viram atributos soltos levam o rótulo original. */
const COL = {
  center: 'cen.', supplier: 'fornecedor', code: 'propriedade', name: 'nome produtor', active: 'ativo',
  city: 'municipio propriedade', address: 'endereco da fazenda', farm: 'nome da fazenda',
  lat: 'latitude', lon: 'longitude',
  regionCode: 'regiao', regionName: 'des regiao', subregion: 'subregiao',
  fieldCode: 'cod. sup.', fieldName: 'des. supervisor',
  qualityCode: 'cod supervisor qualidade', qualityName: 'desc. sup. qualidade',
  lgpd: 'termo lgpd', key: 'possui chave?',
} as const;

/** Atributos guardados em `attrs` (rótulo = cabeçalho do arquivo). Tudo fora desta lista é descartado. */
const ATTR_COLUMNS = [
  'Cen.', 'UF', 'CódigoPost', 'Início do Fornec.', 'Interrupção de Fornecimento', 'Cód. Tp. Forn.',
  'Emite NF', 'Agrupar volume', 'Coleta', 'Status', 'Tipo de Ordenha', 'Distância (Km)', 'Ordenhas Diárias',
  'Ponto de Coleta', 'Referência', 'Nome da Fazenda',
].map(norm);

const KEEP = new Set<string>([...Object.values(COL), ...ATTR_COLUMNS]);

/** Centros que o painel atende por padrão (5055 e o 5059, que aparece nas rotas). Troca: HOB_CENTROS="5055,5059". */
export function defaultCenters(): string[] {
  const env = (typeof process !== 'undefined' ? process.env.HOB_CENTROS : undefined) ?? '';
  const list = env.split(/[\s,;]+/).filter((c) => /^\d{3,6}$/.test(c));
  return list.length ? list : ['5055', '5059'];
}

export function looksLikeProducerCsv(text: string): boolean {
  const first = norm(text.replace(/^﻿/, '').split(/\r?\n/, 1)[0] ?? '');
  return first.includes('propriedade') && first.includes('nome produtor') && first.includes('latitude');
}

export class ProducerCsvError extends Error {}

export interface ProducerCsvResult {
  producers: ProducerInput[];
  /** linhas deixadas de fora, por motivo (a linha de total do fim não conta) */
  skipped: { semCoordenada: number; codigoInvalido: number; outrosCentros: Record<string, number> };
  centers: string[];
}

const num = (s: string | undefined): number | null => {
  const t = (s ?? '').trim();
  if (!t) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

function columns(header: string[]) {
  const idx = new Map<string, number[]>();
  header.forEach((h, i) => {
    const k = norm(h);
    idx.set(k, [...(idx.get(k) ?? []), i]);
  });
  const missing = [COL.code, COL.name, COL.lat, COL.lon].filter((c) => !idx.has(c));
  if (missing.length) {
    const label: Record<string, string> = { propriedade: 'Propriedade', 'nome produtor': 'Nome Produtor', latitude: 'Latitude', longitude: 'Longitude' };
    throw new ProducerCsvError(`Faltam colunas no CSV de produtores: ${missing.map((m) => label[m] ?? m).join(', ')}.`);
  }
  return idx;
}

export function parseProducerCsv(text: string, opts: { centers?: string[] } = {}): ProducerCsvResult {
  const centers = opts.centers ?? defaultCenters();
  const t = parseCsv(text);
  const idx = columns(t.header);
  const at = (row: string[], key: string, n = 0) => {
    const i = idx.get(key)?.[n];
    return i === undefined ? '' : (row[i] ?? '').trim();
  };
  const sup = (code: string, name: string): Supervisor | undefined => {
    if (!name) return undefined;
    return { name, ...(code ? { code } : {}) };
  };

  const producers: ProducerInput[] = [];
  const skipped: ProducerCsvResult['skipped'] = { semCoordenada: 0, codigoInvalido: 0, outrosCentros: {} };
  for (const row of t.rows) {
    const code = at(row, COL.code);
    if (!code && !at(row, COL.name)) continue; // linha de total do fim do SAP
    if (!/^\d{6,12}$/.test(code)) { skipped.codigoInvalido += 1; continue; }
    const center = at(row, COL.center);
    if (center && centers.length && !centers.includes(center)) {
      skipped.outrosCentros[center] = (skipped.outrosCentros[center] ?? 0) + 1;
      continue;
    }
    const lat = num(at(row, COL.lat));
    const lon = num(at(row, COL.lon));
    if (lat === null || lon === null || (lat === 0 && lon === 0)) { skipped.semCoordenada += 1; continue; }
    const name = at(row, COL.name).replace(/\s{2,}/g, ' ');
    if (!name) { skipped.codigoInvalido += 1; continue; }

    const attrs: Record<string, string> = {};
    for (const [k, cols] of idx) {
      if (!ATTR_COLUMNS.includes(k)) continue;
      const i = cols[0]!;
      const v = (row[i] ?? '').trim();
      if (v) attrs[t.header[i]!] = v;
    }
    const supplier = at(row, COL.supplier);
    const regionCode = at(row, COL.regionCode);
    const subCode = at(row, COL.subregion, 0);
    const lgpd = at(row, COL.lgpd).toUpperCase() === 'X';
    const key = at(row, COL.key).toUpperCase();
    producers.push({
      code,
      name,
      attrs,
      location: { lat, lon, valid: lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180 },
      origin: 'csv',
      active: at(row, COL.active).toUpperCase() === 'X',
      ...(supplier ? { supplierCode: supplier } : {}),
      ...(at(row, COL.address) ? { address: at(row, COL.address) } : {}),
      ...(at(row, COL.city) ? { city: at(row, COL.city) } : {}),
      ...(regionCode ? { regionCode } : {}),
      ...(at(row, COL.regionName) ? { regionName: at(row, COL.regionName) } : {}),
      ...(subCode ? { subregionCode: subCode } : {}),
      ...(at(row, COL.subregion, 1) ? { subregionName: at(row, COL.subregion, 1) } : {}),
      ...(sup(at(row, COL.fieldCode), at(row, COL.fieldName)) ? { fieldSupervisor: sup(at(row, COL.fieldCode), at(row, COL.fieldName))! } : {}),
      ...(sup(at(row, COL.qualityCode), at(row, COL.qualityName)) ? { qualitySupervisor: sup(at(row, COL.qualityCode), at(row, COL.qualityName))! } : {}),
      lgpdFormAnswered: lgpd,
      ...(key ? { hasKey: key === 'X' } : {}),
    });
  }
  return { producers, skipped, centers };
}

/**
 * O CSV sem as colunas que o sistema não usa (CPF, RG, e-mail, telefone, nascimento…). É isto que
 * fica guardado entre "conferido" e "aplicado"; o original enviado nunca é gravado.
 */
export function sanitizeProducerCsv(text: string, centers: string[] = defaultCenters()): string {
  const t = parseCsv(text);
  const idx = columns(t.header);
  const keep = t.header.map((h, i) => (KEEP.has(norm(h)) ? i : -1)).filter((i) => i >= 0);
  const ci = idx.get(COL.center)?.[0];
  const rows = t.rows.filter((r) => {
    if (!(r[idx.get(COL.code)![0]!] ?? '').trim()) return false; // total do fim
    const c = ci === undefined ? '' : (r[ci] ?? '').trim();
    return !c || !centers.length || centers.includes(c);
  });
  return toCsv(keep.map((i) => t.header[i]!), rows.map((r) => keep.map((i) => r[i] ?? '')));
}
