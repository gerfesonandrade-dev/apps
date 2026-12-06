import { Menu } from 'lucide-react';
import type { ReactNode } from 'react';
import { Alert } from './ui/Alert';
import { NavLinks } from './NavLinks';

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-bg text-text">
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-on-accent">
        Pular para o conteúdo
      </a>

      {/* celular e tablet: barra no topo com menu */}
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-border bg-surface px-4 lg:hidden">
        <span className="font-bold">ROTAS HOB</span>
        <details className="relative">
          <summary className="flex min-h-touch min-w-touch cursor-pointer list-none items-center justify-center rounded-md hover:bg-surface-raised" aria-label="Abrir menu">
            <Menu aria-hidden size={22} />
          </summary>
          <nav aria-label="Principal" className="absolute right-0 top-full mt-1 w-64 rounded-lg border border-border bg-surface-raised p-2 shadow-pop">
            <NavLinks />
          </nav>
        </details>
      </header>

      {/* computador: barra lateral fixa */}
      <aside className="fixed inset-y-0 left-0 hidden w-[240px] flex-col gap-4 border-r border-border bg-surface p-3 lg:flex">
        <div className="px-3 pt-2 text-lg font-bold">ROTAS HOB</div>
        <nav aria-label="Principal">
          <NavLinks />
        </nav>
      </aside>

      <main id="conteudo" className="mx-auto w-full max-w-content px-4 py-5 lg:ml-[240px] lg:px-6">
        <div className="mb-4">
          <Alert variant="warning" title="Prévia.">
            Painel sem login e com dados de exemplo. O painel de verdade chega junto com o login (marco M3).
          </Alert>
        </div>
        {children}
      </main>
    </div>
  );
}
