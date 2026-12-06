import type { Metadata } from 'next';
import Link from 'next/link';
import { Route as RouteIcon, SearchX } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { LinkButton } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { SearchField } from '@/components/ui/SearchField';
import { fmtDate, fmtDateTime } from '@/lib/bot/format';
import { getData } from '@/lib/data';
import type { RouteSummary } from '@/lib/data/types';
import { requirePanelUser } from '@/lib/panel';

export const metadata: Metadata = { title: 'Rotas' };
export const dynamic = 'force-dynamic';
const PER_PAGE = 20;

const km = (n: number | undefined) => (n === undefined ? '—' : `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(n)} km`);

export default async function Rotas({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const user = await requirePanelUser();
  const { q = '', page = '1' } = await searchParams;
  const n = Math.max(1, Number.parseInt(page, 10) || 1);
  const query = q.trim();
  const res = await getData().listRoutes({ q: query, limit: PER_PAGE, offset: (n - 1) * PER_PAGE });
  const pages = Math.max(1, Math.ceil(res.total / PER_PAGE));
  const href = (p: number) => `/rotas?${new URLSearchParams({ ...(query ? { q: query } : {}), page: String(p) })}`;
  const asOf = res.items.map((r) => r.dataAsOf).filter(Boolean).sort().pop();

  const columns: Column<RouteSummary>[] = [
    { key: 'label', header: 'Rota', primary: true, cell: (r) => <Link className="font-mono font-semibold tabular-nums text-accent-text underline-offset-2 hover:underline" href={`/rotas/${r.id}`}>{r.label}</Link> },
    { key: 'planned', header: 'Planejada em', cell: (r) => fmtDateTime(r.plannedAt) ?? '—' },
    { key: 'km', header: 'Distância', cell: (r) => km(r.distanceKm) },
    { key: 'stops', header: 'Paradas', cell: (r) => `${r.producerCount} produtores · ${r.supportCount} apoios` },
  ];

  return (
    <>
      <PageHeader eyebrow="Consulta" title="Rotas">
        {asOf && <p className="mb-0 mt-2 text-sm text-text-muted">Dados de {fmtDate(asOf)}</p>}
      </PageHeader>
      <Card className="mb-4">
        <SearchField action="/rotas" label="Buscar rota" defaultValue={query} placeholder="Código, como 55001 ou 55106 R" />
        <p className="mb-0 mt-3 text-sm text-text-muted" aria-live="polite">
          {res.total} {res.total === 1 ? 'rota' : 'rotas'}{query ? ` para "${query}"` : ''}
        </p>
      </Card>
      {res.items.length === 0 ? (
        query ? (
          <EmptyState icon={SearchX} title="Nenhuma rota encontrada">Tente só o número da rota, como 55001.</EmptyState>
        ) : (
          <EmptyState icon={RouteIcon} title="Nenhuma rota importada ainda" action={user.role === 'admin' ? <LinkButton href="/importar">Enviar arquivo de rotas</LinkButton> : undefined}>
            As rotas aparecem aqui depois que um administrador envia e aplica o arquivo do SmartQuestion.
          </EmptyState>
        )
      ) : (
        <DataTable caption="Rotas" columns={columns} rows={res.items} rowKey={(r) => r.id} />
      )}
      {pages > 1 && (
        <nav aria-label="Paginação" className="mt-4 flex items-center justify-between gap-3">
          {n > 1 ? <LinkButton variant="secondary" href={href(n - 1)}>‹ Anterior</LinkButton> : <span />}
          <span className="text-sm text-text-muted">Página {n} de {pages}</span>
          {n < pages ? <LinkButton variant="secondary" href={href(n + 1)}>Próxima ›</LinkButton> : <span />}
        </nav>
      )}
    </>
  );
}
