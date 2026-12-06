import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { HobMap, type MapPin } from '@/components/map/HobMap';
import { fmtDate } from '@/lib/bot/format';
import { getData } from '@/lib/data';
import { requirePanelUser } from '@/lib/panel';

export const metadata: Metadata = { title: 'Rota no mapa' };
export const dynamic = 'force-dynamic';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requirePanelUser();
  const { id } = await params;
  const r = await getData().getRoute(id);
  if (!r) notFound();

  const pins: MapPin[] = r.stops.flatMap((s) =>
    s.coord?.valid
      ? [{
          lat: s.coord.lat, lon: s.coord.lon, kind: s.kind, label: String(s.seq),
          title: `${s.seq}. ${s.name}`,
          ...(s.code ? { subtitle: s.code } : {}),
          ...(s.producerId ? { href: `/produtores/${s.producerId}` } : {}),
        }]
      : [],
  );
  const hidden = r.stops.length - pins.length;
  const track = r.track?.map((c): [number, number] => [c.lat, c.lon]);

  return (
    <>
      <Link href={`/rotas/${r.id}`} className="mb-3 inline-flex min-h-touch items-center gap-1 text-sm text-accent-text hover:underline">
        <ChevronLeft aria-hidden size={16} /> Rota {r.label}
      </Link>
      <PageHeader eyebrow="Rota no mapa" title={r.label}>
        {r.dataAsOf && <p className="mb-0 mt-2 text-sm text-text-muted">Dados de {fmtDate(r.dataAsOf)}</p>}
      </PageHeader>
      <div className="mb-4 flex flex-col gap-3">
        {!track && <Alert variant="info">Esta rota não tem trajeto desenhável no arquivo (ausente ou com ponto fora da faixa). Aparecem só as paradas.</Alert>}
        {hidden > 0 && <Alert variant="warning" title={`${hidden} parada(s) fora do mapa.`}>Sem coordenada, ou com coordenada fora da faixa no arquivo. Elas continuam na lista da rota.</Alert>}
      </div>
      <HobMap label={`Mapa da rota ${r.label}`} {...(track ? { track } : {})} pins={pins} />
      <Card className="mt-4">
        <p className="m-0 text-sm text-text-muted">
          Pino redondo laranja é produtor, quadrado azul é apoio (laticínio, lavador, balsa, garagem); o número é a ordem de visita.
          Toque num pino para ver o nome e abrir a ficha. <Link className="text-accent-text underline" href={`/rotas/${r.id}`}>Ver a lista de paradas</Link>.
        </p>
      </Card>
    </>
  );
}
