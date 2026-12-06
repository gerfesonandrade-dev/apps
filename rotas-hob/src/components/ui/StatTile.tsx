export function StatTile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface-raised p-4 shadow-card">
      <div className="text-xs font-medium uppercase tracking-wide text-text-muted">{label}</div>
      <div className="text-xl font-bold tabular-nums">{value}</div>
      {detail && <div className="text-sm text-text-muted">{detail}</div>}
    </div>
  );
}
