import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getData } from '@/lib/data';
import { cookieName, sameOrigin } from '@/lib/panel';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!(await sameOrigin(req))) return new NextResponse('Origem não permitida', { status: 403 });
  const jar = await cookies();
  const token = jar.get(cookieName())?.value;
  if (token) await getData().deletePanelSession(token);
  const res = NextResponse.redirect(new URL('/login?saiu=1', req.url), 303);
  res.cookies.set(cookieName(), '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 0 });
  return res;
}
