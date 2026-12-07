// Monta uma planilha .xlsm FICTÍCIA no formato do relatório Base de Dados (sem macro de verdade),
// só para os testes. Códigos e nomes são inventados.
import { strToU8, zipSync } from 'fflate';

export const HEADER = ['Centro', 'Rota', 'Data Fim', 'Viagem', 'Cod Transp', 'Transportador', 'Data Coleta', 'N° Atendimento', 'Cod Produtor', 'Produtor',
  'Tipo', 'Justificativa PC', 'Justificativa NC', 'Volume 1', 'Volume 2', 'Volume', 'Compartimento', 'Temperatura', 'ALARME',
  'X EXECUTADO', 'Y EXECUTADO', 'X CADASTRO', 'Y CADASTRO', 'REGIAO', 'OBS:'];

export type Cell = string | number | null;
const col = (i: number) => String.fromCharCode(65 + i);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const serial = (iso: string) => Date.parse(iso + 'Z') / 86_400_000 + 25569;

export function row(over: Partial<Record<(typeof HEADER)[number], Cell>>): Cell[] {
  const base: Record<string, Cell> = {
    Centro: '5055', Rota: '55001', 'Data Fim': null, Viagem: 7001, 'Cod Transp': 700123, Transportador: 'MOTORISTA EXEMPLO',
    'Data Coleta': serial('2026-12-05T08:10:00'), 'N° Atendimento': 111000001, 'Cod Produtor': '9000010001', Produtor: 'PRODUTOR EXEMPLO UM',
    Tipo: 'CL', 'Justificativa PC': null, 'Justificativa NC': null, 'Volume 1': 100, 'Volume 2': 50, Volume: 0, Compartimento: 'C1', Temperatura: 4.2,
    ALARME: null, 'X EXECUTADO': -39.1, 'Y EXECUTADO': -12.1, 'X CADASTRO': -39.11, 'Y CADASTRO': -12.11, REGIAO: 'Exemplo', 'OBS:': 'texto livre que nao pode ser importado',
  };
  return HEADER.map((h) => (h in over ? (over as Record<string, Cell>)[h]! : base[h]!));
}

export interface BuildOpts { sheetName?: string; header?: string[]; doctype?: boolean; shared?: boolean; date1904?: boolean }

export function buildXlsm(rows: Cell[][], o: BuildOpts = {}): Uint8Array {
  const header = o.header ?? HEADER;
  const shared: string[] = [];
  const sIdx = (s: string) => { let i = shared.indexOf(s); if (i < 0) { shared.push(s); i = shared.length - 1; } return i; };
  const cell = (v: Cell, r: number, c: number): string => {
    const ref = `${col(c)}${r}`;
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
    return o.shared === false ? `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>` : `<c r="${ref}" t="s"><v>${sIdx(v)}</v></c>`;
  };
  const all = [header, ...rows];
  const sheetData = all.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i + 1, c)).join('')}</row>`).join('');
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${o.doctype ? '<!DOCTYPE x [<!ENTITY a "b">]>' : ''}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetData}</sheetData></worksheet>`;
  const strings = `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${shared.map((s) => `<si><t>${esc(s)}</t></si>`).join('')}</sst>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr${o.date1904 ? ' date1904="1"' : ''}/><sheets><sheet name="_kml" sheetId="2" r:id="rId2"/><sheet name="${o.sheetName ?? 'Base de Dados'}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="x" Target="worksheets/sheet2.xml"/></Relationships>`;
  return zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'xl/workbook.xml': strToU8(workbook),
    'xl/_rels/workbook.xml.rels': strToU8(rels),
    'xl/sharedStrings.xml': strToU8(strings),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
    'xl/worksheets/sheet2.xml': strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>kml</t></is></c></row></sheetData></worksheet>'),
    'xl/vbaProject.bin': new Uint8Array([1, 2, 3, 4]),
  });
}
