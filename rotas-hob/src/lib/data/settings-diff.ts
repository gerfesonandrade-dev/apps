import { SETTING_DEFS, type Settings } from '../settings';

/**
 * Só o que mudou de fato, no formato `{ chave: "antes → depois" }`. Valor ausente conta como o
 * padrão (é o que o bot usa), então regravar o padrão não aparece como mudança.
 */
export function diff(before: Settings, after: Settings): Record<string, string> {
  const out: Record<string, string> = {};
  for (const d of SETTING_DEFS) {
    const a = before[d.key] ?? d.def;
    const b = after[d.key] ?? d.def;
    if (a !== b) out[d.key] = `${a} → ${b}`;
  }
  return out;
}
