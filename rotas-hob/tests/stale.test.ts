import { describe, expect, it } from 'vitest';
import { shouldAlertToday, staleness } from '@/lib/data/stale';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 20, 15, 0, 0);

describe('dados desatualizados', () => {
  it('conta dias corridos e só passa do limite depois dele', () => {
    expect(staleness(new Date(NOW - 3 * DAY).toISOString(), NOW, 7)).toEqual({ stale: false, days: 3 });
    expect(staleness(new Date(NOW - 7 * DAY).toISOString(), NOW, 7)).toEqual({ stale: false, days: 7 });
    expect(staleness(new Date(NOW - 8 * DAY).toISOString(), NOW, 7)).toEqual({ stale: true, days: 8 });
  });
  it('sem data ou data ilegível conta como parado, sem número de dias', () => {
    expect(staleness(undefined, NOW, 7)).toEqual({ stale: true, days: null });
    expect(staleness('lixo', NOW, 7)).toEqual({ stale: true, days: null });
  });
  it('data no futuro não dá dias negativos', () => {
    expect(staleness(new Date(NOW + 2 * DAY).toISOString(), NOW, 7)).toEqual({ stale: false, days: 0 });
  });
  it('o aviso do Telegram sai no primeiro dia depois do limite e a cada 7 dias, nunca antes', () => {
    const days = Array.from({ length: 30 }, (_, i) => i);
    expect(days.filter((d) => shouldAlertToday(d, 7))).toEqual([8, 15, 22, 29]);
    expect(shouldAlertToday(null, 7)).toBe(false);
  });
});
