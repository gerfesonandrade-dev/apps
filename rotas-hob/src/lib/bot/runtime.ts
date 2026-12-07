import type { Bot } from 'grammy';
import { getData } from '../data';
import { createBot } from './bot';
import { liveCollectionFor, liveCollectionText } from '../tlc/live';

const g = globalThis as unknown as { __hobBot?: Bot };

export function getBot(): Bot {
  if (g.__hobBot) return g.__hobBot;
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const pepper = process.env.PIN_PEPPER;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN ausente');
  if (!pepper || pepper.length < 32) throw new Error('PIN_PEPPER ausente ou curto (mínimo 32 caracteres)');
  g.__hobBot = createBot({
    token,
    data: getData(),
    live: async (code) => { const l = await liveCollectionFor(code); return l ? liveCollectionText(l) : undefined; },
    config: { pepper, bootstrapCode: process.env.BOOTSTRAP_ADMIN_CODE || undefined, panelUrl: process.env.APP_URL || undefined },
  });
  return g.__hobBot;
}
