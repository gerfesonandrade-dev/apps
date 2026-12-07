import { getSnapshot } from './client';
import type { LiveCollection } from './types';

/** "hoje às 08:12, 540 L" · "03/12 às 08:00, há 3 d 2 h sem coleta". Horário da Bahia, como a API manda. */
export function liveCollectionText(l: LiveCollection): string {
  const hhmm = l.at.slice(11, 16);
  const when = l.today ? `hoje às ${hhmm}` : `${l.at.slice(8, 10)}/${l.at.slice(5, 7)} às ${hhmm}`;
  const liters = l.liters !== undefined ? `, ${new Intl.NumberFormat('pt-BR').format(Math.round(l.liters))} L` : '';
  const h = l.hoursWithout;
  const gap = !l.today && h !== undefined && h >= 24 ? `, há ${Math.floor(h / 24)} d ${h % 24} h sem coleta` : '';
  return `${when}${liters}${gap}`;
}

/**
 * Última coleta do produtor segundo o SmartQuestion agora. Nunca atrapalha a ficha: sem token,
 * com dados de demonstração, com erro ou demorando mais que `waitMs`, devolve undefined.
 */
export async function liveCollectionFor(code: string, waitMs = 3000): Promise<LiveCollection | undefined> {
  try {
    const res = await Promise.race([
      getSnapshot(),
      new Promise<undefined>((r) => setTimeout(() => r(undefined), waitMs).unref?.()),
    ]);
    if (!res || res.state !== 'ok' || res.demo) return undefined;
    return res.snapshot.lastByCode[code];
  } catch {
    return undefined;
  }
}
