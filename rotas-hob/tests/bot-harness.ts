import { expect } from 'vitest';
import type { Bot } from 'grammy';
import { createBot } from '@/lib/bot/bot';
import type { MemoryData } from '@/lib/data/memory';
import { seededData } from './helpers';

export const PEPPER = 'p'.repeat(40);
export const BOOT = 'codigo-de-teste-unico';

export interface Call { method: string; payload: Record<string, any> }

export function makeHarness(opts: { failDelete?: boolean; data?: MemoryData; config?: Partial<Parameters<typeof createBot>[0]['config']>; live?: (code: string) => Promise<string | undefined> } = {}) {
  let clock = Date.UTC(2026, 11, 6, 15, 0, 0); // 06/12/2026 12:00 em Brasília
  const data = opts.data ?? seededData({ now: () => clock });
  const calls: Call[] = [];
  let failDelete = opts.failDelete ?? false;
  const bot: Bot = createBot({
    token: '123:TEST',
    data,
    ...(opts.live ? { live: opts.live } : {}),
    botInfo: { id: 1, is_bot: true, first_name: 'hob', username: 'hob_bot', can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false, has_topics_enabled: false, allows_users_to_create_topics: false } as any,
    config: { pepper: PEPPER, bootstrapCode: BOOT, now: () => clock, ...opts.config },
  });
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, any> });
    if (method === 'deleteMessage' && failDelete) {
      return { ok: false, error_code: 400, description: 'Bad Request: message can\'t be deleted' } as any;
    }
    return { ok: true, result: method === 'sendMessage' ? { message_id: 99, date: 0, chat: { id: 1, type: 'private' } } : true } as any;
  });

  let uid = 1000;
  const h = {
    bot, data, calls,
    advance(ms: number) { clock += ms; },
    now: () => clock,
    setFailDelete(v: boolean) { failDelete = v; },
    texts() { return calls.filter((c) => c.method === 'sendMessage').map((c) => String(c.payload.text)); },
    last() { return h.texts().at(-1) ?? ''; },
    clear() { calls.length = 0; },
    async say(from: number, text: string, opts2: { chat?: 'private' | 'group'; updateId?: number } = {}) {
      uid += 1;
      const isCmd = text.startsWith('/');
      const cmdLen = isCmd ? (text.indexOf(' ') === -1 ? text.length : text.indexOf(' ')) : 0;
      await bot.handleUpdate({
        update_id: opts2.updateId ?? uid,
        message: {
          message_id: uid, date: Math.floor(clock / 1000),
          chat: { id: from, type: opts2.chat ?? 'private', ...(opts2.chat === 'group' ? { title: 'g' } : { first_name: 'U' }) } as any,
          from: { id: from, is_bot: false, first_name: `User${from}` },
          text,
          ...(isCmd ? { entities: [{ type: 'bot_command', offset: 0, length: cmdLen }] } : {}),
        },
      } as any);
    },
    async sendLocation(from: number, latitude: number, longitude: number) {
      uid += 1;
      await bot.handleUpdate({
        update_id: uid,
        message: {
          message_id: uid, date: Math.floor(clock / 1000),
          chat: { id: from, type: 'private', first_name: 'U' } as any,
          from: { id: from, is_bot: false, first_name: `User${from}` },
          location: { latitude, longitude },
        },
      } as any);
    },
    async press(from: number, data2: string) {
      uid += 1;
      await bot.handleUpdate({
        update_id: uid,
        callback_query: {
          id: String(uid), chat_instance: 'x', data: data2,
          from: { id: from, is_bot: false, first_name: `User${from}` },
          message: { message_id: 5, date: 0, chat: { id: from, type: 'private', first_name: 'U' } },
        },
      } as any);
    },
    /** botões do último sendMessage com teclado, em lista plana. */
    buttons(): { text: string; callback_data?: string; url?: string }[] {
      const withKb = calls.filter((c) => c.method === 'sendMessage' && c.payload.reply_markup).at(-1);
      return (withKb?.payload.reply_markup?.inline_keyboard ?? []).flat();
    },
    async makeAdmin(id = 1, pin = '4321') {
      await h.say(id, `/ativar ${BOOT}`);
      await h.say(id, pin);
      await h.say(id, pin);
    },
    async makeUser(adminId: number, id: number, pin = '1234') {
      await h.say(adminId, `/autorizar ${id}`);
      await h.say(id, '/start');
      await h.say(id, pin);
      await h.say(id, pin);
    },
  };
  return h;
}

export function expectIncludes(text: string, ...parts: string[]) {
  for (const p of parts) expect(text).toContain(p);
}
