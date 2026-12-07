import type { SupportKind } from './types';

export const SUPPORT_KIND_LABEL: Record<SupportKind, string> = {
  apoio: 'Apoio', laticinio: 'Laticínio', lavador: 'Lavador', balsa: 'Balsa', garagem: 'Garagem', outro: 'Outro', agregada: 'Coleta agregada',
};

/** Palavras da busca de apoio, sem acento e no singular simples ("laticínios" acha "laticinio"). */
export function supportTokens(q: string): string[] {
  return q
    .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .split(/[^a-z0-9-]+/).filter(Boolean)
    .map((t) => (t.length > 4 && t.endsWith('s') ? t.slice(0, -1) : t))
    .slice(0, 6);
}
