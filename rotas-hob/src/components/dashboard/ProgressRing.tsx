/** Rosca de progresso. O número também está em texto, então o gráfico não carrega a informação sozinho. */
export function ProgressRing({ pct, size = 120, label }: { pct: number; size?: number; label: string }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, pct));
  return (
    <div className="relative flex-none" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg viewBox="0 0 120 120" width={size} height={size} className="-rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" strokeWidth="12" className="stroke-border" />
        <circle cx="60" cy="60" r={r} fill="none" strokeWidth="12" strokeLinecap="round" className="stroke-map-route" strokeDasharray={`${(v / 100) * c} ${c}`} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="font-display text-2xl tabular-nums">{v}%</span>
        <span className="mt-1 text-xs text-text-muted">coletado</span>
      </div>
    </div>
  );
}
