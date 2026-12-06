export const nf = new Intl.NumberFormat('pt-BR');
export const liters = (n: number) => `${nf.format(Math.round(n))} L`;
/** "2026-12-06 17:26:36" → "17:26" */
export const timeOf = (ts?: string) => (ts && ts.length >= 16 ? ts.slice(11, 16) : '—');
export const dayOf = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
export function relHours(h: number) {
  return h >= 48 ? `${Math.floor(h / 24)} d ${h % 24} h` : `${h} h`;
}
