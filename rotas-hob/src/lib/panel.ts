import { notFound } from 'next/navigation';

/**
 * O painel ainda não tem login (marco M3). Em produção ele só aparece com
 * HOB_PANEL_PREVIEW=1 de propósito, para ninguém expor a prévia sem querer.
 */
export function assertPanelEnabled(): void {
  if (process.env.NODE_ENV === 'production' && process.env.HOB_PANEL_PREVIEW !== '1') notFound();
}
