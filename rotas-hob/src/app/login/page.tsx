import type { Metadata } from 'next';
import { Send } from 'lucide-react';
import { AuthShell } from '@/components/AuthShell';
import { Alert } from '@/components/ui/Alert';

export const metadata: Metadata = { title: 'Entrar' };
export const dynamic = 'force-dynamic';

const STEPS = [
  <>Abra a conversa com o bot do ROTAS HOB no Telegram.</>,
  <>Envie <code className="font-mono">/painel</code> e digite o seu PIN, se pedir.</>,
  <>Toque no link que o bot enviar. Ele vale 5 minutos e funciona uma vez.</>,
];

export default async function Login({ searchParams }: { searchParams: Promise<{ erro?: string; saiu?: string }> }) {
  const { erro, saiu } = await searchParams;
  const bot = (process.env.TELEGRAM_BOT_USERNAME ?? '').replace(/^@/, '');
  const botLink = /^[A-Za-z0-9_]{5,32}$/.test(bot) ? `https://t.me/${bot}` : null;
  return (
    <AuthShell>
      <h1 className="m-0 font-display text-2xl">Entrar no painel</h1>
      <p className="mb-5 mt-1 text-sm text-text-muted">O acesso é pelo Telegram, sem senha para decorar.</p>
      <div className="mb-4 flex flex-col gap-3 empty:hidden">
        {erro === 'link' && <Alert variant="error" title="Esse link não vale mais.">Ele vence em poucos minutos e só funciona uma vez. Peça um novo ao bot.</Alert>}
        {saiu === '1' && <Alert variant="info" title="Você saiu do painel.">Para voltar, peça um link novo ao bot.</Alert>}
      </div>
      <ol className="m-0 list-none space-y-4 p-0">
        {STEPS.map((s, i) => (
          <li key={i} className="flex gap-3 text-sm">
            <span aria-hidden className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-accent text-sm font-bold text-on-accent">{i + 1}</span>
            <span className="pt-0.5">{s}</span>
          </li>
        ))}
      </ol>
      {botLink && (
        <a href={botLink} rel="noopener noreferrer" className="mt-6 inline-flex min-h-touch w-full items-center justify-center gap-2 rounded-full bg-accent px-5 text-sm font-semibold text-on-accent hover:bg-accent-hover">
          <Send aria-hidden size={18} /> Abrir o bot no Telegram
        </a>
      )}
      <p className="mb-0 mt-5 text-sm text-text-muted">Ainda não tem acesso? Peça a um administrador para liberar o seu Telegram.</p>
    </AuthShell>
  );
}
