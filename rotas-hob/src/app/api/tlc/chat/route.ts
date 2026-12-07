import { NextResponse } from 'next/server';
import { getData } from '@/lib/data';
import { getPanelUser, sameOrigin } from '@/lib/panel';
import { askTlc } from '@/lib/tlc/client';
import { signCallback, verifyCallback } from '@/lib/tlc/sign';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// limite por usuário: 20 mensagens por minuto (memória do processo; basta para uma equipe pequena)
const hits = new Map<string, number[]>();
function allowed(id: string): boolean {
  const now = Date.now();
  const list = (hits.get(id) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= 20) { hits.set(id, list); return false; }
  list.push(now);
  hits.set(id, list);
  return true;
}

/** Comandos de consulta liberados no painel. Qualquer outro comando com barra é recusado. */
const READ_COMMANDS = new Set([
  '/hoje', '/dia', '/saida', '/saidas', '/pendentes', '/semcoleta', '/rota', '/produtor', '/sos', '/socorro',
  '/movimento_rotas', '/alertas', '/tlc', '/espelho',
]);

/**
 * Conversa com a TLC pelo painel. Só administrador, e só leitura: o servidor nunca manda `confirmado`,
 * comando com barra só passa se estiver na lista acima, e botão que altera dado nem chega ao navegador
 * (o cliente descarta os que a API marca como mutation).
 */
export async function POST(req: Request) {
  if (!(await sameOrigin(req))) return NextResponse.json({ erro: 'origem' }, { status: 403 });
  const user = await getPanelUser();
  if (!user) return NextResponse.json({ erro: 'sessão' }, { status: 401 });
  if (user.role !== 'admin') return NextResponse.json({ erro: 'A conversa com a TLC é só para administradores.' }, { status: 403 });
  if (!allowed(user.id)) return NextResponse.json({ erro: 'Muitas mensagens seguidas. Espere um minuto.' }, { status: 429 });

  const body = (await req.json().catch(() => null)) as { text?: unknown; callback?: unknown; sig?: unknown } | null;
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  const callback = typeof body?.callback === 'string' ? body.callback : '';
  if (!!text === !!callback || text.length > 500 || callback.length > 48 || !/^[\w-]*$/.test(callback)) {
    return NextResponse.json({ erro: 'Mensagem inválida.' }, { status: 400 });
  }
  // botão: só vale o que o servidor ofereceu a esta pessoa (assinado); nunca um callback montado à mão
  if (callback && !verifyCallback(user.id, callback, body?.sig)) {
    return NextResponse.json({ erro: 'Esse botão não é válido. Peça a consulta de novo.' }, { status: 400 });
  }
  if (text.startsWith('/') && !READ_COMMANDS.has(text.split(/\s+/)[0]!.toLowerCase())) {
    return NextResponse.json({ erro: 'Esse comando não está liberado no painel. Use o bot do Telegram.' }, { status: 400 });
  }
  try {
    const reply = await askTlc(`painel-${user.id}`.slice(0, 80), callback ? { callback } : { text });
    await getData().logSearch(user.id, `tlc: ${text || '[botão]'}`.slice(0, 200), reply.texts.length).catch(() => {});
    return NextResponse.json({ ...reply, buttons: reply.buttons.map((b) => ({ ...b, sig: signCallback(user.id, b.callback) })) });
  } catch {
    return NextResponse.json({ erro: 'A TLC não respondeu agora. Tente de novo em instantes.' }, { status: 502 });
  }
}
