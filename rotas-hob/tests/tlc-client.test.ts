import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askTlc } from '@/lib/tlc/client';

describe('conversa com a TLC', () => {
  beforeEach(() => { process.env.TLC_API_TOKEN = 'teste'; });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.TLC_API_TOKEN; });

  it('manda só comando e conversa, nunca confirmado, e descarta botão que altera dado', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      ok: true,
      messages: [
        { type: 'text', text: 'Resposta' },
        { type: 'buttons', buttons: [[{ text: 'Ver', callback: 'aaa', mutation: false }, { text: 'Cobrar', callback: 'bbb', mutation: true }, { text: 'Sem flag', callback: 'ccc' }]] },
      ],
    })));
    vi.stubGlobal('fetch', fetchMock);
    const r = await askTlc('painel-1', { text: '/hoje' });
    expect(r.texts).toEqual(['Resposta']);
    expect(r.buttons).toEqual([{ text: 'Ver', callback: 'aaa' }]);
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    const sent = JSON.parse(String(init.body));
    expect(sent).toEqual({ conversa: 'painel-1', incluir_arquivos: false, comando: '/hoje' });
    expect('confirmado' in sent).toBe(false);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer teste');
  });

  it('erro da API vira erro para quem chamou, sem vazar o token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: false, error: { message: 'limite' } }))));
    await expect(askTlc('painel-1', { text: '/hoje' })).rejects.toThrow('limite');
  });
});
