import { NextResponse } from 'next/server';
import { getData } from '@/lib/data';
import { cookieName, SESSION_HOURS, sameOrigin } from '@/lib/panel';

export const dynamic = 'force-dynamic';

const back = (req: Request, path: string) => NextResponse.redirect(new URL(path, req.url), 303);

export async function POST(req: Request) {
  if (!(await sameOrigin(req))) return new NextResponse('Origem não permitida', { status: 403 });
  const form = await req.formData().catch(() => null);
  const token = form?.get('t');
  if (typeof token !== 'string') return back(req, '/login?erro=link');
  const data = getData();
  const user = await data.consumeLoginToken(token);
  if (!user) return back(req, '/login?erro=link');
  const session = await data.createPanelSession(user.id, SESSION_HOURS * 3_600_000);
  await data.audit(user.id, 'painel.entrar', 'app_users', user.id);
  const res = back(req, '/');
  res.cookies.set(cookieName(), session.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_HOURS * 3600,
  });
  return res;
}
