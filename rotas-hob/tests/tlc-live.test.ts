import { describe, expect, it } from 'vitest';
import { buildSnapshot } from '@/lib/tlc/snapshot';
import { fixtureRaw } from '@/lib/tlc/fixtures';
import { liveCollectionText } from '@/lib/tlc/live';
import { makeHarness } from './bot-harness';

describe('última coleta por produtor (SmartQuestion)', () => {
  const raw = fixtureRaw(new Date('2026-12-06T15:00:00Z'));
  const s = buildSnapshot(raw);

  it('quem foi coletado hoje traz o horário de hoje (e os litros, se a API mandar)', () => {
    const c = raw.coletas[3]!;
    expect(s.lastByCode[c.code]).toMatchObject({ at: c.end, today: true });
    const withL = buildSnapshot({ ...raw, coletas: [{ ...c, liters: 540.4 }] });
    expect(withL.lastByCode[c.code]).toMatchObject({ today: true, liters: 540.4 });
  });

  it('quem está na lista de pendências traz a última coleta conhecida e as horas sem coleta', () => {
    const p = raw.pendencias.rows[0]!;
    expect(s.lastByCode[p.code]).toEqual({ at: p.last_collection, today: true, hoursWithout: 80 });
    const old = buildSnapshot({ ...raw, pendencias: { rows: [{ ...p, last_collection: '2026-12-03 08:00:00' }] } });
    expect(old.lastByCode[p.code]).toEqual({ at: '2026-12-03 08:00:00', today: false, hoursWithout: 80 });
  });

  it('a coleta de hoje vale mais que a linha de pendência; produtor desconhecido não aparece; a mais recente do dia ganha', () => {
    const c = raw.coletas[0]!;
    const both = buildSnapshot({
      ...raw,
      coletas: [c, { ...c, start: `${raw.meta.iso} 12:00:00`, end: `${raw.meta.iso} 12:05:00` }],
      pendencias: { rows: [{ ...raw.pendencias.rows[0]!, code: c.code }] },
    });
    expect(both.lastByCode[c.code]).toMatchObject({ at: `${raw.meta.iso} 12:05:00`, today: true });
    expect(both.lastByCode['999999999']).toBeUndefined();
  });

  it('o texto: hoje às HH:MM, com litros; dia antigo com dd/mm e o tempo parado', () => {
    expect(liveCollectionText({ at: '2026-12-06 08:12:00', today: true, liters: 540.4 })).toBe('hoje às 08:12, 540 L');
    expect(liveCollectionText({ at: '2026-12-06 08:12:00', today: true })).toBe('hoje às 08:12');
    expect(liveCollectionText({ at: '2026-12-03 08:00:00', today: false, hoursWithout: 74 })).toBe('03/12 às 08:00, há 3 d 2 h sem coleta');
    expect(liveCollectionText({ at: '2026-12-05 16:00:00', today: false, hoursWithout: 20 })).toBe('05/12 às 16:00');
  });
});

describe('ficha do bot com a última coleta ao vivo', () => {
  it('mostra a linha quando o SmartQuestion responde', async () => {
    const h = makeHarness({ live: async (code) => (code === '1200000001' ? 'hoje às 08:12, 540 L' : undefined) });
    await h.makeAdmin(1);
    h.clear();
    await h.say(1, '1200000001');
    expect(h.last()).toContain('Última coleta (SmartQuestion): hoje às 08:12, 540 L');
  });
  it('sem resposta, com erro ou texto com HTML, a ficha sai igual e segura', async () => {
    const off = makeHarness({ live: async () => undefined });
    await off.makeAdmin(1); off.clear();
    await off.say(1, '1200000001');
    expect(off.last()).toContain('MARIA DAS DORES EXEMPLO');
    expect(off.last()).not.toContain('SmartQuestion');

    const boom = makeHarness({ live: async () => { throw new Error('fora do ar'); } });
    await boom.makeAdmin(1); boom.clear();
    await boom.say(1, '1200000001');
    expect(boom.last()).toContain('MARIA DAS DORES EXEMPLO');

    const html = makeHarness({ live: async () => '<b>x</b>' });
    await html.makeAdmin(1); html.clear();
    await html.say(1, '1200000001');
    expect(html.last()).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
});
