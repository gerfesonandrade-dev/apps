import type { Metadata } from 'next';
import { Logo } from '@/components/Logo';
import { Alert } from '@/components/ui/Alert';

export const metadata: Metadata = { title: 'Entrar', referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

/**
 * O link do bot abre ESTA página, que só mostra um botão. O link só é gasto no clique (POST):
 * o Telegram e outros apps abrem links sozinhos para montar a prévia, e isso gastaria o link
 * antes de a pessoa usar.
 */
export default async function Entrar({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams;
  const ok = typeof t === 'string' && /^[A-Za-z0-9_-]{8,24}$/.test(t);
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 px-4">
      <h1 className="m-0"><Logo size={44} /></h1>
      {ok ? (
        <form method="post" action="/api/painel/entrar" className="flex flex-col gap-3">
          <input type="hidden" name="t" value={t} />
          <p className="text-sm text-text-muted">Confirme para abrir o painel neste aparelho. Este link funciona uma vez.</p>
          <button type="submit" className="min-h-touch rounded-md bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-hover">
            Entrar no painel
          </button>
        </form>
      ) : (
        <Alert variant="error" title="Link inválido.">Envie /painel ao bot no Telegram para receber um link novo.</Alert>
      )}
    </main>
  );
}
