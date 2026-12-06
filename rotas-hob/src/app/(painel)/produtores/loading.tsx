export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Carregando produtores" className="flex flex-col gap-3">
      <div className="h-6 w-40 rounded-md bg-surface" />
      <div className="h-11 rounded-md bg-surface" />
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="h-12 rounded-md bg-surface" />
      ))}
    </div>
  );
}
