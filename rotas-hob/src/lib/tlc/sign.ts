import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * O painel só repassa à TLC botões que o próprio servidor ofereceu àquela pessoa. Cada botão
 * (somente leitura) sai com uma assinatura ligada ao usuário; sem ela, um administrador não
 * consegue montar à mão um callback que altere dado na TLC. Sem estado: funciona com várias
 * instâncias do servidor.
 */
function key(): string | undefined {
  return process.env.TLC_API_TOKEN || undefined;
}

export function signCallback(userId: string, callback: string): string {
  const k = key();
  if (!k) return '';
  return createHmac('sha256', k).update(`tlc-callback\n${userId}\n${callback}`).digest('base64url').slice(0, 27);
}

export function verifyCallback(userId: string, callback: string, sig: unknown): boolean {
  if (typeof sig !== 'string' || !key()) return false;
  const want = Buffer.from(signCallback(userId, callback));
  const got = Buffer.from(sig);
  return want.length > 0 && want.length === got.length && timingSafeEqual(want, got);
}
