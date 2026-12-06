import type { Metadata } from 'next';
import { Logo } from '@/components/Logo';
import { Alert } from '@/components/ui/Alert';

export const metadata: Metadata = { title: 'Entrar' };
export const dynamic = 'force-dynamic';

export default async function Login({ searchParams }: { searchParams: Promise<{ erro?: string; saiu?: string }> }) {
  const { erro, saiu } = await searchParams;
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 px-4">
      <h1 className="m-0"><Logo size={44} /></h1>
      {erro === 'link' && (
        <Alert variant="error" title="Esse link não vale mais.">Ele vence em poucos minutos e só funciona uma vez.</Alert>
      )}
      {saiu === '1' && <Alert variant="info" title="Você saiu do painel.">Para voltar, peça um link novo ao bot.</Alert>}
      <h2 className="text-lg font-bold">Entrar no painel</h2>
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>Abra a conversa com o bot do ROTAS HOB no Telegram.</li>
        <li>Envie <code className="font-mono">/painel</code> e digite o seu PIN, se pedir.</li>
        <li>Toque no link que o bot enviar. Ele vale 5 minutos e funciona uma vez.</li>
      </ol>
      <p className="text-sm text-text-muted">Ainda não tem acesso? Peça a um administrador para liberar o seu Telegram.</p>
    </main>
  );
}
