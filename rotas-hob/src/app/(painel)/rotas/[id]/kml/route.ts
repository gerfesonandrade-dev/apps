import { NextResponse } from 'next/server';
import { getData } from '@/lib/data';
import { getPanelUser } from '@/lib/panel';

export const dynamic = 'force-dynamic';

/** Baixa o KML da rota vigente (o trecho da rota como veio no envio, dentro de um <kml> válido). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getPanelUser();
  if (!user) return new NextResponse('Sessão expirada. Entre de novo pelo bot.', { status: 401 });
  const { id } = await params;
  const data = getData();
  const kml = await data.getRouteKml(id);
  if (!kml) return new NextResponse('Rota não encontrada.', { status: 404 });
  await data.audit(user.id, 'rota.baixar_kml', 'routes', id).catch(() => {});
  return new NextResponse(kml.xml, {
    headers: {
      'Content-Type': 'application/vnd.google-earth.kml+xml; charset=utf-8',
      'Content-Disposition': `attachment; filename="${kml.filename.replace(/[^\w.-]/g, '_')}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
