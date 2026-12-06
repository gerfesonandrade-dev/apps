export default function Loading() {
  const box = 'animate-pulse rounded-xl bg-surface-raised shadow-soft';
  return (
    <div role="status" aria-label="Carregando a operação do dia" className="space-y-4">
      <div className="h-12 w-64 animate-pulse rounded-md bg-surface-raised" />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <div className={`${box} h-52`} />
          <div className="grid gap-4 sm:grid-cols-2"><div className={`${box} h-24`} /><div className={`${box} h-24`} /><div className={`${box} h-24`} /><div className={`${box} h-24`} /></div>
          <div className={`${box} h-96`} />
        </div>
        <div className="space-y-4"><div className={`${box} h-64`} /><div className={`${box} h-56`} /></div>
      </div>
      <span className="sr-only">Carregando…</span>
    </div>
  );
}
