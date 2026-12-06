import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET, POST } from '@/app/api/telegram/webhook/route';

const req = (headers: Record<string, string> = {}) =>
  new Request('http://localhost/api/telegram/webhook', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{"update_id":1}' });

describe('webhook do Telegram: segredo conferido antes de qualquer trabalho', () => {
  const old = { s: process.env.TELEGRAM_WEBHOOK_SECRET, t: process.env.TELEGRAM_BOT_TOKEN, p: process.env.PIN_PEPPER };
  beforeEach(() => { delete process.env.TELEGRAM_BOT_TOKEN; delete process.env.PIN_PEPPER; });
  afterEach(() => {
    for (const [k, v] of [['TELEGRAM_WEBHOOK_SECRET', old.s], ['TELEGRAM_BOT_TOKEN', old.t], ['PIN_PEPPER', old.p]] as const) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  });

  it('sem segredo configurado no servidor: 503, nunca aceita', async () => {
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    expect((await POST(req({ 'x-telegram-bot-api-secret-token': 'qualquer' }))).status).toBe(503);
  });

  it('cabeçalho ausente, errado ou de outro tamanho: 401', async () => {
    process.env.TELEGRAM_WEBHOOK_SECRET = 'segredo-de-teste-123';
    for (const h of [{} as Record<string, string>, { 'x-telegram-bot-api-secret-token': 'errado' }, { 'x-telegram-bot-api-secret-token': 'segredo-de-teste-12' }, { 'x-telegram-bot-api-secret-token': '' }]) {
      expect((await POST(req(h))).status).toBe(401);
    }
  });

  it('segredo certo passa da porta (aqui para em 503 porque o bot não está configurado, e não em 401)', async () => {
    process.env.TELEGRAM_WEBHOOK_SECRET = 'segredo-de-teste-123';
    expect((await POST(req({ 'x-telegram-bot-api-secret-token': 'segredo-de-teste-123' }))).status).toBe(503);
  });

  it('GET não é permitido', () => {
    expect(GET().status).toBe(405);
  });
});
