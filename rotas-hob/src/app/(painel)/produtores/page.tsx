import type { Metadata } from 'next';
import Link from 'next/link';
import { SearchX } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { CopyCode } from '@/components/ui/CopyCode';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { LinkButton } from '@/components/ui/Button';
import { SearchField } from '@/components/ui/SearchField';
import { Alert } from '@/components/ui/Alert';
import { getData } from '@/lib/data';
import { requirePanelUser } from '@/lib/panel';

export const metadata: Metadata = { title: 'Produtores' };
const PER_PAGE = 20;

type Row = { id: string; code: string; name: string };

export default async function Produtores({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; ok?: string }> }) {
  await requirePanelUser();
  const { q = '', page = '1', ok } = await searchParams;
  const n = Math.max(1, Number.parseInt(page, 10) || 1);
  const data = getData();
  const query = q.trim();
  const opts = { limit: PER_PAGE, offset: (n - 1) * PER_PAGE };
  const res = query ? await data.searchProducers(query, opts) : await data.listProducers(opts);
  const pages = Math.max(1, Math.ceil(res.total / PER_PAGE));
  const href = (p: number) => `/produtores?${new URLSearchParams({ ...(query ? { q: query } : {}), page: String(p) })}`;

  const columns: Column<Row>[] = [
    { key: 'name', header: 'Nome', primary: true, cell: (r) => <Link className="font-semibold text-accent-text underline-offset-2 hover:underline" href={`/produtores/${r.id}`}>{r.name}</Link> },
    { key: 'code', header: 'Código', cell: (r) => <CopyCode code={r.code} /> },
  ];

  return (
    <>
      <PageHeader eyebrow="Cadastro" title="Produtores" />
      {ok === 'apagado' && <div className="mb-4"><Alert variant="success">Produtor apagado. O código ficou na lista de bloqueio e os KML de rota guardados foram reescritos.</Alert></div>}
      <Card className="mb-4">
        <SearchField action="/produtores" label="Buscar produtor" defaultValue={query} placeholder="Código ou nome" />
        <p className="mb-0 mt-3 text-sm text-text-muted" aria-live="polite">
          {res.total} {res.total === 1 ? 'produtor' : 'produtores'}{query ? ` para "${query}"` : ''}
        </p>
      </Card>
      {res.items.length === 0 ? (
        <EmptyState icon={SearchX} title="Nada encontrado">
          Tente o código ou parte do nome, com pelo menos 2 letras.
        </EmptyState>
      ) : (
        <DataTable caption="Produtores" columns={columns} rows={res.items} rowKey={(r) => r.id} />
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
