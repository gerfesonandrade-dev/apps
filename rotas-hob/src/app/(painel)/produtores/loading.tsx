export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Carregando produtores" className="flex flex-col gap-4">
      <div className="h-7 w-44 rounded-md bg-surface" />
      <div className="h-28 rounded-xl bg-surface" />
      <div className="h-80 rounded-xl bg-surface" />
    </div>
  );
}
