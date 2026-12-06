import type { ReactNode } from 'react';

/** Cabeçalho das páginas do painel: sobretítulo, título em Montserrat e ação à direita. */
export function PageHeader({ eyebrow, title, action, children }: { eyebrow?: string; title: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && <p className="m-0 text-sm text-text-muted">{eyebrow}</p>}
        <h1 className="m-0 break-words font-display text-xl">{title}</h1>
        {children}
      </div>
      {action}
    </header>
  );
}
