import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getData } from '@/lib/data';
import { alertAdmins } from '@/lib/bot/alert';
import { shouldAlertToday, staleness } from '@/lib/data/stale';
import { SETTING_DEFS } from '@/lib/settings';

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
  const data = getData();
  const r = await data.cleanup();
  // dados parados: avisa os administradores no primeiro dia depois do limite e a cada 7 dias
  let alerted = false;
  try {
    const limit = (await data.getSettings())['dados.alerta_dias'] ?? SETTING_DEFS.find((d) => d.key === 'dados.alerta_dias')!.def;
    const st = staleness((await data.stats()).dataAsOf, Date.now(), limit);
    if (shouldAlertToday(st.days, limit)) {
      await alertAdmins(`⚠️ <b>Dados dos produtores desatualizados.</b>\nA última atualização foi há ${st.days} dias (o aviso é depois de ${limit}). Envie o arquivo novo em Envios, no painel.`);
      alerted = true;
    }
  } catch {
    /* o aviso é extra: a limpeza já foi feita */
  }
  return NextResponse.json({ ok: true, ...r, alerted });
}
