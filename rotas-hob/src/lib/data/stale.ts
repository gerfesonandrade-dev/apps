/** Há quantos dias (inteiros, em dias corridos) os dados dos produtores estão parados. */
export function staleness(dataAsOf: string | undefined, nowMs: number, limitDays: number): { stale: boolean; days: number | null } {
  if (!dataAsOf) return { stale: true, days: null };
  const t = Date.parse(dataAsOf);
  if (Number.isNaN(t)) return { stale: true, days: null };
  const days = Math.max(0, Math.floor((nowMs - t) / 86_400_000));
  return { stale: days > limitDays, days };
}

/**
 * Quando o cron diário manda o aviso no Telegram: no primeiro dia em que passou do limite e, depois,
 * a cada 7 dias (não enche a conversa todo dia). Sem nenhum dado enviado ainda, não avisa.
 */
export function shouldAlertToday(days: number | null, limitDays: number): boolean {
  if (days === null || days <= limitDays) return false;
  return (days - limitDays - 1) % 7 === 0;
}
