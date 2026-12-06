import type { Metadata } from 'next';
import { assertPanelEnabled } from '@/lib/panel';
import { Logo } from '@/components/Logo';
import { Alert } from '@/components/ui/Alert';

export const metadata: Metadata = { title: 'Entrar' };
export const dynamic = 'force-dynamic';

export default function Login() {
  assertPanelEnabled();
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 px-4">
      <h1 className="m-0"><Logo size={44} /></h1>
      <Alert variant="info" title="Tela S01.">O login com e-mail e senha chega no marco M3.</Alert>
      <form className="flex flex-col gap-3" aria-disabled>
        <div className="flex flex-col gap-1">
          <label htmlFor="email" className="text-sm font-semibold">E-mail</label>
          <input id="email" type="email" disabled className="min-h-touch rounded-md border border-border-input bg-surface px-3 text-text-muted" />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="senha" className="text-sm font-semibold">Senha</label>
          <input id="senha" type="password" disabled className="min-h-touch rounded-md border border-border-input bg-surface px-3 text-text-muted" />
        </div>
        <button type="button" disabled className="min-h-touch rounded-md bg-accent px-4 text-sm font-semibold text-on-accent opacity-50">Entrar</button>
      </form>
    </main>
  );
}
