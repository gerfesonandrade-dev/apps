import type { Metadata } from 'next';
import Link from 'next/link';
import { ScrollText } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { AUDIT_GROUPS, AUDIT_LABEL, metaPairs } from '@/lib/admin/audit';
import { fmtDateTime } from '@/lib/bot/format';
import { getData } from '@/lib/data';
import type { AuditEntry } from '@/lib/data/types';
import { requireAdmin } from '@/lib/panel';

export const metadata: Metadata = { title: 'Auditoria' };
export const dynamic = 'force-dynamic';
const PER_PAGE = 30;

export default async function Page({ searchParams }: { searchParams: Promise<{ grupo?: string; page?: string }> }) {
  await requireAdmin();
  const { grupo = '', page = '1' } = await searchParams;
  const prefix = grupo in AUDIT_GROUPS ? grupo : '';
  const n = Math.max(1, Number.parseInt(page, 10) || 1);
  const data = getData();
  const [res, users] = await Promise.all([
    data.listAudit({ ...(prefix ? { prefix } : {}), limit: PER_PAGE, offset: (n - 1) * PER_PAGE }),
    data.listUsers(),
  ]);
  const names = new Map(users.map((u) => [u.id, u.displayName]));
  const pages = Math.max(1, Math.ceil(res.total / PER_PAGE));
  const href = (p: number) => `/auditoria?${new URLSearchParams({ ...(prefix ? { grupo: prefix } : {}), page: String(p) })}`;

  const target = (e: AuditEntry) => {
    if (!e.entityId) return null;
    if (e.entity === 'app_users') return names.get(e.entityId) ?? 'pessoa removida';
    if (e.entity === 'import_batches' && e.action !== 'importacao.descartar') return <Link className="text-accent-text underline" href={`/importar/${e.entityId}`}>abrir envio</Link>;
    if (e.entity === 'routes') return <Link className="text-accent-text underline" href={`/rotas/${encodeURIComponent(e.entityId)}`}>{e.entityId}</Link>;
    return null;
  };

  const columns: Column<AuditEntry>[] = [
    { key: 'at', header: 'Quando', cell: (e) => fmtDateTime(new Date(e.at).toISOString()) ?? '—' },
    { key: 'who', header: 'Quem', cell: (e) => e.actorName ?? (e.actorId ? 'pessoa removida' : 'sistema') },
    {
      key: 'what', header: 'O quê', primary: true,
      cell: (e) => {
        const t = target(e);
        return <span>{AUDIT_LABEL[e.action] ?? e.action}{t ? <> {t}</> : null}</span>;
      },
    },
    { key: 'meta', header: 'Detalhes', cell: (e) => metaPairs(e.meta).join(' · ') || '—' },
  ];

  return (
    <>
      <PageHeader eyebrow="Acesso" title="Auditoria">
        <p className="mb-0 mt-2 text-sm text-text-muted">Quem autorizou, aplicou, baixou ou apagou o quê. Os registros mais recentes primeiro.</p>
      </PageHeader>

      <form method="get" action="/auditoria" className="mb-4 flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="grupo" className="text-sm font-medium">Mostrar</label>
          <select id="grupo" name="grupo" defaultValue={prefix} className="min-h-touch rounded-lg border border-border bg-surface px-3 text-base">
            <option value="">Tudo</option>
            {Object.entries(AUDIT_GROUPS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </div>
        <button type="submit" className="min-h-touch rounded-lg bg-accent px-4 font-semibold text-on-accent hover:bg-accent-hover">Filtrar</button>
      </form>

      {res.items.length === 0 ? (
        <EmptyState icon={ScrollText} title="Nenhum registro">Quando alguém autorizar um usuário, aplicar um envio ou baixar um KML, aparece aqui.</EmptyState>
      ) : (
        <>
          <DataTable caption="Registros de auditoria" columns={columns} rows={res.items} rowKey={(e) => e.id} />
          <Card className="mt-4">
            <nav aria-label="Páginas" className="flex items-center justify-between text-sm">
              {n > 1 ? <Link className="min-h-touch inline-flex items-center text-accent-text underline" href={href(n - 1)}>Anterior</Link> : <span />}
              <span className="text-text-muted">Página {n} de {pages} · {res.total} registros</span>
              {n < pages ? <Link className="min-h-touch inline-flex items-center text-accent-text underline" href={href(n + 1)}>Próxima</Link> : <span />}
            </nav>
          </Card>
        </>
      )}
    </>
  );
}
