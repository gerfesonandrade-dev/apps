import { Menu, Search } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { AppUser } from '@/lib/data/types';
import { Alert } from './ui/Alert';
import { Logo } from './Logo';
import { NavLinks } from './NavLinks';
import { OpenChatButton, TlcChatProvider } from './TlcChat';

function UserBox({ user, preview }: { user: AppUser; preview: boolean }) {
  return (
    <div className="flex items-center gap-3 text-sm">
      <div className="min-w-0 text-right max-lg:text-left">
        <p className="m-0 max-w-[160px] truncate font-semibold">{user.displayName}</p>
        <p className="m-0 text-xs text-text-muted">{user.role === 'admin' ? 'Administrador' : 'Consulta'}</p>
      </div>
      {!preview && (
        <form method="post" action="/api/painel/sair">
          <button type="submit" className="min-h-touch rounded-md border border-border-input px-3 font-medium hover:bg-surface">Sair</button>
        </form>
      )}
    </div>
  );
}

function SearchBox({ className = '' }: { className?: string }) {
  return (
    <form action="/produtores" role="search" aria-label="Busca rápida de produtor" className={`relative ${className}`}>
      <label htmlFor="busca-global" className="sr-only">Buscar produtor por código ou nome</label>
      <Search aria-hidden size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-text-muted" />
      <input
        id="busca-global" name="q" type="search" autoComplete="off" placeholder="Buscar produtor por código ou nome"
        className="min-h-touch w-full rounded-pill border border-border-input bg-surface-raised pl-11 pr-4 text-sm"
      />
    </form>
  );
}

export function AppShell({ children, user, preview }: { children: ReactNode; user: AppUser; preview: boolean }) {
  const isAdmin = user.role === 'admin';
  return (
    <TlcChatProvider>
      <div className="min-h-screen bg-surface text-text">
        <a href="#conteudo" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-on-accent">
          Pular para o conteúdo
        </a>

        {/* barra lateral estreita: ícone e nome, sempre visíveis */}
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-[104px] flex-col items-center gap-4 rounded-r-xl bg-surface-raised py-5 shadow-soft lg:flex">
          <Link href="/" aria-label="ROTAS HOB, início" className="rounded-lg">
            <Image src="/brand/icone-192.png" alt="" width={44} height={44} priority />
          </Link>
          <nav aria-label="Principal" className="w-full flex-1 overflow-y-auto px-2">
            <NavLinks isAdmin={isAdmin} variant="rail" />
          </nav>
        </aside>

        <div className="lg:ml-[104px]">
          {/* barra superior */}
          <header className="sticky top-0 z-20 bg-surface px-4 py-3 lg:px-8">
            <div className="mx-auto flex max-w-content items-center gap-3">
              <div className="lg:hidden"><Logo size={28} /></div>
              <SearchBox className="hidden flex-1 md:block md:max-w-xl" />
              <div className="ml-auto flex items-center gap-2">
                {isAdmin && <OpenChatButton variant="quiet" className="bg-surface-raised max-sm:min-w-touch max-sm:px-0" label="Conversar com o SmartQuestion"><span className="hidden sm:inline">SmartQuestion</span></OpenChatButton>}
                <div className="hidden lg:block"><UserBox user={user} preview={preview} /></div>
                <details className="relative lg:hidden">
                  <summary className="flex min-h-touch min-w-touch cursor-pointer list-none items-center justify-center rounded-md bg-surface-raised" aria-label="Abrir menu">
                    <Menu aria-hidden size={22} />
                  </summary>
                  <div className="absolute right-0 top-full mt-1 w-64 rounded-lg border border-border bg-surface-raised p-2 shadow-pop">
                    <nav aria-label="Principal"><NavLinks isAdmin={isAdmin} variant="list" /></nav>
                    <div className="mt-2 border-t border-border pt-2"><UserBox user={user} preview={preview} /></div>
                  </div>
                </details>
              </div>
            </div>
            <SearchBox className="mx-auto mt-3 max-w-content md:hidden" />
          </header>

          <main id="conteudo" className="mx-auto w-full max-w-content px-4 pb-10 pt-2 lg:px-8">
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
      </div>
    </TlcChatProvider>
  );
}
