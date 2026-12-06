import { createHmac } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';

export const PIN_RE = /^\d{4,6}$/;

// O PIN passa por HMAC com um segredo do servidor antes do argon2id: quem roubar só o banco
// não consegue testar PINs offline (o espaço é de 1 milhão de combinações).
function peppered(pin: string, pepper: string): string {
  return createHmac('sha256', pepper).update(pin).digest('hex');
}

export async function hashPin(pin: string, pepper: string): Promise<string> {
  return hash(peppered(pin, pepper), { algorithm: 2 /* argon2id */ });
}

export async function verifyPin(stored: string, pin: string, pepper: string): Promise<boolean> {
  try {
    return await verify(stored, peppered(pin, pepper));
  } catch {
    return false;
  }
}
