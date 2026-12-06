import type { ReactNode } from 'react';

/** Cartão do painel: fundo elevado sobre o fundo suave da página, cantos grandes, sombra leve. */
export function Card({ title, action, children, className = '', id }: { title?: string; action?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  const hid = id ? `${id}-t` : undefined;
  return (
    <section aria-labelledby={hid} className={`rounded-xl bg-surface-raised p-5 shadow-soft ${className}`}>
      {(title || action) && (
        <header className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 id={hid} className="m-0 text-base font-bold">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}
