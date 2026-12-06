import { Search } from 'lucide-react';

/** Formulário GET: funciona sem JavaScript e deixa a busca na URL. */
export function SearchField({ label, name = 'q', defaultValue, placeholder, action }: { label: string; name?: string; defaultValue?: string; placeholder?: string; action: string }) {
  return (
    <form action={action} method="get" role="search" className="flex flex-col gap-1">
      <label htmlFor={`f-${name}`} className="text-sm font-semibold">{label}</label>
      <div className="flex gap-2">
        <input
          id={`f-${name}`} name={name} type="search" defaultValue={defaultValue} placeholder={placeholder}
          autoComplete="off" enterKeyHint="search"
          className="min-h-touch w-full rounded-md border border-border-input bg-bg px-3 text-base text-text placeholder:text-text-muted"
        />
        <button type="submit" className="inline-flex min-h-touch min-w-touch items-center justify-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-hover">
          <Search aria-hidden size={18} />
          <span>Buscar</span>
        </button>
      </div>
    </form>
  );
}
