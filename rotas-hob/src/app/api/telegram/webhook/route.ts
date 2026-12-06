import { timingSafeEqual } from 'node:crypto';
import { webhookCallback } from 'grammy';
import { getBot } from '@/lib/bot/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function sameSecret(got: string | null, expected: string): boolean {
  if (!got) return false;
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request): Promise<Response> {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret) return new Response('webhook sem segredo configurado', { status: 503 });
  // O segredo é conferido ANTES de qualquer trabalho (inclusive iniciar o bot): quem não for
  // o Telegram não gasta CPU nem faz o servidor chamar a API.
  if (!sameSecret(req.headers.get('x-telegram-bot-api-secret-token'), secret)) {
    return new Response('não autorizado', { status: 401 });
  }
  let handler: (req: Request) => Promise<Response>;
  try {
    handler = webhookCallback(getBot(), 'std/http', { secretToken: secret });
  } catch (e) {
    console.error('[webhook] configuração inválida:', e instanceof Error ? e.message : e);
    return new Response('bot indisponível', { status: 503 });
  }
  return handler(req);
}

export function GET(): Response {
  return new Response('Método não permitido', { status: 405 });
}
