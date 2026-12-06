import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getData } from './data';
import type { AppUser } from './data/types';

/** Sessão do painel: 8 horas corridas. Depois disso, /painel no bot gera outro link. */
export const SESSION_HOURS = 8;
export const LOGIN_LINK_MINUTES = 5;

/** `__Host-` exige HTTPS; em desenvolvimento local (http) usa o nome simples. */
export const cookieName = () => (process.env.NODE_ENV === 'production' ? '__Host-hob_painel' : 'hob_painel');

/**
 * Prévia sem login: só vale quando NÃO há banco configurado, ou seja, com os dados fictícios
 * de fixtures/. Com DATABASE_URL o login é sempre exigido, mesmo com HOB_PANEL_PREVIEW=1.
 */
export function previewMode(): boolean {
  return process.env.HOB_PANEL_PREVIEW === '1' && !process.env.DATABASE_URL;
}

const PREVIEW_USER: AppUser = { id: 'previa', telegramId: 0, displayName: 'Prévia', role: 'admin', status: 'ativo' };

export async function getPanelUser(): Promise<AppUser | null> {
  if (previewMode()) return PREVIEW_USER;
  const token = (await cookies()).get(cookieName())?.value;
  if (!token) return null;
  return getData().getPanelSession(token);
}

/**
 * Cada página chama isto (e não só o layout): em navegação entre páginas o Next não
 * renderiza o layout de novo, então a checagem tem que estar junto do acesso ao dado.
 */
export async function requirePanelUser(): Promise<AppUser> {
  const u = await getPanelUser();
  if (!u) redirect('/login');
  return u;
}

export async function requireAdmin(): Promise<AppUser> {
  const u = await requirePanelUser();
  if (u.role !== 'admin') redirect('/?erro=permissao');
  return u;
}

/** POST do painel só é aceito do próprio site (bloqueia envio de formulário vindo de outro domínio). */
export async function sameOrigin(req: Request): Promise<boolean> {
  const origin = req.headers.get('origin');
  if (!origin) return false;
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host');
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
