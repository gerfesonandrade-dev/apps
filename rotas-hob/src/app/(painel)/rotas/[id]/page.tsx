import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft, Download, Map as MapIcon, TriangleAlert } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { LinkButton } from '@/components/ui/Button';
import { CopyCode } from '@/components/ui/CopyCode';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatTile } from '@/components/ui/StatTile';
import { Chip } from '@/components/ui/StatusChip';
import { fmtDate, fmtDateTime } from '@/lib/bot/format';
import { getData } from '@/lib/data';
import type { RouteStopView, SupportKind } from '@/lib/data/types';
import { requirePanelUser } from '@/lib/panel';

export const metadata: Metadata = { title: 'Rota' };
export const dynamic = 'force-dynamic';

const SUPPORT: Record<SupportKind, string> = { apoio: 'Apoio', laticinio: 'Laticínio', lavador: 'Lavador', balsa: 'Balsa', garagem: 'Garagem', outro: 'Apoio' };

export default async function Rota({ params }: { params: Promise<{ id: string }> }) {
  await requirePanelUser();
  const { id } = await params;
  const r = await getData().getRoute(id);
  if (!r) notFound();
  const invalid = r.stops.filter((s) => s.coord && !s.coord.valid).length;
  const unknown = r.stops.filter((s) => s.kind === 'produtor' && !s.producerId).length;

  const columns: Column<RouteStopView>[] = [
    { key: 'seq', header: '#', cell: (s) => <span className="font-mono tabular-nums">{s.seq}</span> },
    {
      key: 'name', header: 'Parada', primary: true,
      cell: (s) => (
        <span className="flex flex-wrap items-center gap-x-2">
          {s.producerId ? <Link className="font-semibold text-accent-text underline-offset-2 hover:underline" href={`/produtores/${s.producerId}`}>{s.name}</Link> : <span className="font-semibold">{s.name}</span>}
          {s.code && <CopyCode code={s.code} />}
        </span>
      ),
    },
    { key: 'kind', header: 'Tipo', cell: (s) => (s.kind === 'produtor' ? (s.producerId ? 'Produtor' : 'Produtor (sem ficha)') : SUPPORT[s.supportKind ?? 'apoio']) },
    {
      key: 'coord', header: 'Coordenadas',
      cell: (s) => !s.coord ? <span aria-label="sem coordenada">—</span> : (
        <span className="flex flex-wrap items-center gap-2">
          <code className="font-mono tabular-nums">{s.coord.lat}, {s.coord.lon}</code>
          {!s.coord.valid && <Chip tone="warn" icon={TriangleAlert}>fora da faixa</Chip>}
        </span>
      ),
    },
  ];

  return (
    <>
      <Link href="/rotas" className="mb-3 inline-flex min-h-touch items-center gap-1 text-sm text-accent-text hover:underline">
        <ChevronLeft aria-hidden size={16} /> Rotas
      </Link>
      <PageHeader
        eyebrow="Rota"
        title={r.label}
        action={
          <div className="flex flex-wrap gap-2">
            <LinkButton href={`/rotas/${r.id}/mapa`} variant="secondary"><MapIcon aria-hidden size={18} /> Ver no mapa</LinkButton>
            <LinkButton href={`/rotas/${r.id}/kml`} variant="secondary"><Download aria-hidden size={18} /> Baixar KML</LinkButton>
          </div>
        }
      >
        {r.dataAsOf && <p className="mb-0 mt-2 text-sm text-text-muted">Dados de {fmtDate(r.dataAsOf)}</p>}
      </PageHeader>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Distância" value={r.distanceKm === undefined ? '—' : `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(r.distanceKm)} km`} />
        <StatTile label="Produtores" value={String(r.producerCount)} />
        <StatTile label="Apoios" value={String(r.supportCount)} />
        <StatTile
          compact
          label="Planejada em"
          value={fmtDate(r.plannedAt) ?? '—'}
          detail={`${r.plannedAt ? `às ${fmtDateTime(r.plannedAt)?.split(', ')[1] ?? ''} · ` : ''}${r.endedAt ? `fim ${fmtDateTime(r.endedAt)}` : 'sem data de fim'}`}
        />
      </div>

      <div className="mb-4 flex flex-col gap-3">
        {invalid > 0 && <Alert variant="warning" title={`${invalid} parada(s) com coordenada fora da faixa.`}>Elas aparecem aqui, mas não entram no mapa nem na busca por proximidade.</Alert>}
        {unknown > 0 && <Alert variant="info" title={`${unknown} produtor(es) sem ficha.`}>Ainda não estão cadastrados (ou foram apagados a pedido). A parada continua na rota.</Alert>}
      </div>

      <DataTable caption={`Paradas da rota ${r.label}, na ordem de visita`} columns={columns} rows={r.stops} rowKey={(s) => String(s.seq)} />
    </>
  );
}
