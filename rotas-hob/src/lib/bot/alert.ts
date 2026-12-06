import { getData } from '../data';
import { getBot } from './runtime';

/** Manda um aviso (HTML do Telegram) a cada administrador ativo. Sem token do bot, não faz nada. */
export async function alertAdmins(text: string): Promise<void> {
  if (!process.env.TELEGRAM_BOT_TOKEN) return;
  const bot = getBot();
  for (const u of await getData().listUsers()) {
    if (u.role !== 'admin' || u.status !== 'ativo') continue;
    try {
      await bot.api.sendMessage(u.telegramId, text, { parse_mode: 'HTML' });
    } catch {
      /* administrador que bloqueou o bot não derruba os outros */
    }
  }
}
