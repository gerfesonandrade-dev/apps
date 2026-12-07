/** CSV mínimo (RFC 4180): aspas, aspas duplas escapadas, quebra de linha dentro de campo, BOM. */

export interface CsvTable {
  header: string[];
  rows: string[][];
  delimiter: string;
}

/** UTF-8 (com ou sem BOM); se não for UTF-8 válido, Windows-1252 (exportações antigas do SAP/Excel). */
export function decodeText(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  return text.replace(/^﻿/, '');
}

function detectDelimiter(firstLine: string): string {
  let best = ',';
  let max = -1;
  for (const d of [',', ';', '\t']) {
    let n = 0;
    let q = false;
    for (const c of firstLine) {
      if (c === '"') q = !q;
      else if (c === d && !q) n += 1;
    }
    if (n > max) { max = n; best = d; }
  }
  return best;
}

export function parseCsv(text: string): CsvTable {
  const src = text.replace(/^﻿/, '');
  const delimiter = detectDelimiter(src.split(/\r?\n/, 1)[0] ?? '');
  const all: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let touched = false; // a linha tem algo (para não criar linha em branco no fim)
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i += 1; } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"') { quoted = true; touched = true; }
    else if (c === delimiter) { row.push(field); field = ''; touched = true; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i += 1;
      if (touched || field) { row.push(field); all.push(row); }
      row = []; field = ''; touched = false;
    } else { field += c; touched = true; }
  }
  if (touched || field) { row.push(field); all.push(row); }
  const [header = [], ...rows] = all;
  return { header: header.map((h) => h.trim()), rows, delimiter };
}

const quote = (v: string) => (/[",\n\r;\t]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function toCsv(header: string[], rows: string[][]): string {
  return [header, ...rows].map((r) => r.map(quote).join(',')).join('\n') + '\n';
}
