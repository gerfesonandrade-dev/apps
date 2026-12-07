import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryData } from '@/lib/data/memory';

const asked: unknown[] = [];
let role: 'admin' | 'consulta' = 'admin';
let userId = 'u1';

vi.mock('@/lib/panel', () => ({
  sameOrigin: async () => true,
  getPanelUser: async () => ({ id: userId, telegramId: 1, displayName: 'A', role, status: 'ativo' }),
}));
vi.mock('@/lib/tlc/client', () => ({
  askTlc: async (_c: string, input: unknown) => {
    asked.push(input);
    return { texts: ['ok'], buttons: [{ text: 'Ver', callback: 'ver_1' }] };
  },
}));
const data = new MemoryData();
vi.mock('@/lib/data', () => ({ getData: () => data }));

const { POST } = await import('@/app/api/tlc/chat/route');
const { signCallback, verifyCallback } = await import('@/lib/tlc/sign');
const post = (body: unknown) => POST(new Request('http://x/api/tlc/chat', { method: 'POST', body: JSON.stringify(body) }));

describe('conversa com a TLC pelo painel: botões assinados', () => {
  beforeEach(() => { process.env.TLC_API_TOKEN = 'token-de-teste-123'; asked.length = 0; role = 'admin'; userId = 'u1'; });
  afterEach(() => { delete process.env.TLC_API_TOKEN; });

  it('a resposta traz os botões assinados e o botão assinado é repassado', async () => {
    const r = await (await post({ text: '/hoje' })).json();
    const b = r.buttons[0];
    expect(b.sig).toBe(signCallback('u1', 'ver_1'));
    const ok = await post({ callback: b.callback, sig: b.sig });
    expect(ok.status).toBe(200);
    expect(asked.at(-1)).toEqual({ callback: 'ver_1' });
  });

  it('callback montado à mão (sem assinatura, errada, de outra pessoa, de outro texto) não chega à TLC', async () => {
    const before = asked.length;
    const sigOther = signCallback('u2', 'ver_1');
    for (const body of [
      { callback: 'confirmar_apagar' },
      { callback: 'confirmar_apagar', sig: signCallback('u1', 'ver_1') },
      { callback: 'ver_1', sig: sigOther },
      { callback: 'ver_1', sig: 'x' },
      { callback: 'ver_1', sig: 123 },
    ]) {
      const res = await post(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(asked.length).toBe(before);
  });

  it('sem a chave do servidor nenhum botão vale; perfil consulta continua sem acesso', async () => {
    const sig = signCallback('u1', 'ver_1');
    delete process.env.TLC_API_TOKEN;
    expect(verifyCallback('u1', 'ver_1', sig)).toBe(false);
    expect(signCallback('u1', 'ver_1')).toBe('');
    process.env.TLC_API_TOKEN = 'token-de-teste-123';
    role = 'consulta';
    expect((await post({ text: '/hoje' })).status).toBe(403);
  });
});
