import type { ReactNode } from 'react';

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** no celular, colunas "secundárias" ficam só no cartão expandido */
  primary?: boolean;
}

/** Tabela no computador, lista de cartões no celular (sem rolagem horizontal). */
export function DataTable<T>({ columns, rows, rowKey, caption }: { columns: Column<T>[]; rows: T[]; rowKey: (r: T) => string; caption: string }) {
  return (
    <>
      <div className="hidden overflow-hidden rounded-lg border border-border bg-surface-raised shadow-card md:block">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className="border-b border-border px-3 py-2 text-left font-semibold text-text-muted">{c.header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={rowKey(r)}>
                {columns.map((c) => (
                  <td key={c.key} className="h-12 border-b border-border px-3">{c.cell(r)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-col gap-3 md:hidden" aria-label={caption}>
        {rows.map((r) => (
          <li key={rowKey(r)} className="rounded-lg border border-border bg-surface-raised p-4 shadow-card">
            {columns.map((c) => (
              <div key={c.key} className={c.primary ? 'font-semibold' : 'mt-1 flex items-center justify-between gap-3 text-sm'}>
                {!c.primary && <span className="text-text-muted">{c.header}</span>}
                <span className="min-w-0 break-words">{c.cell(r)}</span>
              </div>
            ))}
          </li>
        ))}
      </ul>
    </>
  );
}
