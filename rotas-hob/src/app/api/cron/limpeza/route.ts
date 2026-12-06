import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getData } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** Limpeza diária. O Vercel Cron manda `Authorization: Bearer $CRON_SECRET`; sem o segredo configurado a rota não funciona. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const got = req.headers.get('authorization') ?? '';
  const want = `Bearer ${secret ?? ''}`;
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  if (!secret || secret.length < 16 || a.length !== b.length || !timingSafeEqual(a, b)) {
    return new NextResponse('Não autorizado', { status: 401 });
  }
  const r = await getData().cleanup();
  return NextResponse.json({ ok: true, ...r });
}
