import { Menu } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AppUser } from '@/lib/data/types';
import { Alert } from './ui/Alert';
import { Logo } from './Logo';
import { NavLinks } from './NavLinks';

function UserBox({ user, preview }: { user: AppUser; preview: boolean }) {
  return (
    <div className="border-t border-border px-3 pt-3 text-sm">
      <p className="m-0 truncate font-semibold">{user.displayName}</p>
      <p className="m-0 text-text-muted">{user.role === 'admin' ? 'Administrador' : 'Consulta'}</p>
      {!preview && (
        <form method="post" action="/api/painel/sair" className="mt-2">
          <button type="submit" className="min-h-touch w-full rounded-md border border-border-input px-3 text-left font-medium hover:bg-surface-raised">
            Sair
          </button>
        </form>
      )}
    </div>
  );
}

export function AppShell({ children, user, preview }: { children: ReactNode; user: AppUser; preview: boolean }) {
  const isAdmin = user.role === 'admin';
  return (
    <div className="min-h-screen bg-bg text-text">
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-on-accent">
        Pular para o conteúdo
      </a>

      {/* celular e tablet: barra no topo com menu */}
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-border bg-surface px-4 lg:hidden">
        <Logo size={28} />
        <details className="relative">
          <summary className="flex min-h-touch min-w-touch cursor-pointer list-none items-center justify-center rounded-md hover:bg-surface-raised" aria-label="Abrir menu">
            <Menu aria-hidden size={22} />
          </summary>
          <nav aria-label="Principal" className="absolute right-0 top-full mt-1 w-64 rounded-lg border border-border bg-surface-raised p-2 shadow-pop">
            <NavLinks isAdmin={isAdmin} />
          </nav>
          <div className="mt-2"><UserBox user={user} preview={preview} /></div>
        </details>
      </header>

      {/* computador: barra lateral fixa */}
      <aside className="fixed inset-y-0 left-0 hidden w-[240px] flex-col gap-4 border-r border-border bg-surface p-3 lg:flex">
        <div className="px-3 pt-2"><Logo /></div>
        <nav aria-label="Principal" className="flex-1">
          <NavLinks isAdmin={isAdmin} />
        </nav>
        <UserBox user={user} preview={preview} />
      </aside>

      <main id="conteudo" className="mx-auto w-full max-w-content px-4 py-5 lg:ml-[240px] lg:px-6">
        {preview && (
          <div className="mb-4">
            <Alert variant="warning" title="Prévia.">
              Painel sem login e com dados de exemplo. Com DATABASE_URL configurado o login pelo Telegram é obrigatório.
            </Alert>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
