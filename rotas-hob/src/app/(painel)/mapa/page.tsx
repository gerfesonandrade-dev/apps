import type { Metadata } from 'next';
import { Alert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { HobMap, type MapDot, type MapPin } from '@/components/map/HobMap';
import { getData } from '@/lib/data';
import { requirePanelUser } from '@/lib/panel';

export const metadata: Metadata = { title: 'Mapa geral' };
export const dynamic = 'force-dynamic';

export default async function Page({ searchParams }: { searchParams: Promise<{ rota?: string }> }) {
  await requirePanelUser();
  const { rota = '' } = await searchParams;
  const data = getData();
  const [points, routes, stats] = await Promise.all([data.listMapPoints(), data.listRoutes({ limit: 200 }), data.stats()]);
  const route = rota ? await data.getRoute(rota) : null;

  const dots: MapDot[] = points.map((p) => ({ lat: p.lat, lon: p.lon, title: p.name, subtitle: p.code, href: `/produtores/${p.id}` }));
  const pins: MapPin[] = route
    ? route.stops.flatMap((s) =>
        s.coord?.valid
          ? [{
              lat: s.coord.lat, lon: s.coord.lon, kind: s.kind, label: String(s.seq),
              title: `${s.seq}. ${s.name}`,
              ...(s.code ? { subtitle: s.code } : {}),
              ...(s.producerId ? { href: `/produtores/${s.producerId}` } : {}),
            }]
          : [],
      )
    : [];
  const track = route?.track?.map((c): [number, number] => [c.lat, c.lon]);
  const sem = stats.producersWithoutValidLocation;

  return (
    <>
      <PageHeader eyebrow="Consulta" title="Mapa geral">
        <p className="mb-0 mt-2 text-sm text-text-muted">{points.length} pontos de produtores com coordenada válida.</p>
      </PageHeader>

      <form method="get" action="/mapa" className="mb-4 flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="rota" className="text-sm font-medium">Destacar uma rota</label>
          <select id="rota" name="rota" defaultValue={route ? route.id : ''} className="min-h-touch rounded-lg border border-border bg-surface px-3 text-base">
            <option value="">Nenhuma</option>
            {routes.items.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </div>
        <button type="submit" className="min-h-touch rounded-lg bg-accent px-4 font-semibold text-on-accent hover:bg-accent-hover">Mostrar</button>
      </form>

      <div className="mb-4 flex flex-col gap-3">
        {rota && !route && <Alert variant="warning">Rota não encontrada. O mapa mostra só os produtores.</Alert>}
        {sem > 0 && <Alert variant="info" title={`${sem} produtor(es) sem coordenada válida.`}>Eles não aparecem no mapa. A lista de produtores mostra quais são.</Alert>}
      </div>

      <HobMap label="Mapa geral dos produtores" dots={dots} pins={pins} {...(track ? { track } : {})} />
      <Card className="mt-4">
        <p className="m-0 text-sm text-text-muted">Cada ponto laranja é uma coordenada de produtor. Toque num ponto para ver o nome e abrir a ficha.</p>
      </Card>
    </>
  );
}
