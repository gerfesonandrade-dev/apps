// O <description> do KML do SmartQuestion é HTML solto: segmentos separados por <br>,
// quase todos no formato "Chave: valor". Alguns segmentos não têm rótulo (endereço,
// cidade, tipo de coleta). Esta função separa os dois grupos sem inventar nada.

export interface ParsedDescription {
  /** chave → valor, na ordem de aparição; chave repetida mantém a última. */
  fields: Record<string, string>;
  /** segmentos sem rótulo, em ordem, com o índice do segmento. */
  bare: { index: number; text: string }[];
  /** índice do primeiro segmento com rótulo (-1 se não houver). */
  firstKeyedIndex: number;
  segmentCount: number;
}

const KEY = /^([^:\n<]{2,70}?):[ \t]*([\s\S]*)$/;

export function parseDescription(raw: string): ParsedDescription {
  const segments = raw
    .replace(/\r/g, '')
    .split(/<br\s*\/?>/i)
    .map((s) => s.trim());
  const fields: Record<string, string> = {};
  const bare: { index: number; text: string }[] = [];
  let firstKeyedIndex = -1;
  segments.forEach((seg, index) => {
    if (seg === '' || seg === '-') return;
    const m = KEY.exec(seg);
    if (m && m[1] && !/\s{2,}/.test(m[1])) {
      if (firstKeyedIndex < 0) firstKeyedIndex = index;
      fields[m[1].trim()] = (m[2] ?? '').trim();
    } else {
      bare.push({ index, text: seg });
    }
  });
  return { fields, bare, firstKeyedIndex, segmentCount: segments.length };
}

/** "258.0" → 258; "1.000,5" → 1000.5; vazio → undefined. */
export function parseNumber(v: string | undefined): number | undefined {
  if (v === undefined) return undefined;
  const t = v.trim();
  if (t === '') return undefined;
  const normalized = /,/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : undefined;
}

/** "128942.0" → "128942" (códigos vêm como número do SAP). */
export function parseCodeLike(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const t = v.trim().replace(/\.0+$/, '');
  return t === '' ? undefined : t;
}

export function parseBool(v: string | undefined): boolean | undefined {
  if (v === undefined) return undefined;
  const t = v.trim().toLowerCase();
  if (t === 'true') return true;
  if (t === 'false') return false;
  return undefined;
}

/**
 * "09/10/2026 10:27:44" (horário de Brasília) → ISO em UTC.
 * O Brasil não tem horário de verão desde 2019, então o deslocamento é fixo em -03:00.
 */
export function parseBrDateTime(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(v.trim());
  if (!m) return undefined;
  const [, dd, mm, yyyy, hh = '00', mi = '00', ss = '00'] = m;
  const d = new Date(`${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}-03:00`);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}
