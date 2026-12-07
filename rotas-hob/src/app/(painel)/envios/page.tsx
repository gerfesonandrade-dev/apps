import type { Metadata } from 'next';
import Link from 'next/link';
import { Inbox } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { LinkButton } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusChip } from '@/components/ui/StatusChip';
import { fmtDateTime } from '@/lib/bot/format';
import { getSql } from '@/lib/db';
import { listBatches, type BatchView } from '@/lib/import/batches';
import { requireAdmin } from '@/lib/panel';

export const metadata: Metadata = { title: 'Envios' };
export const dynamic = 'force-dynamic';

const KIND: Record<string, string> = { rotas: 'Rotas', produtores: 'Produtores', misto: 'Misto', movimento: 'Movimento' };

export default async function Page({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  await requireAdmin();
  const { ok } = await searchParams;
  const hasDb = !!process.env.DATABASE_URL;
  const rows = hasDb ? await listBatches(getSql(), 50) : [];

  const columns: Column<BatchView>[] = [
    { key: 'file', header: 'Arquivo', primary: true, cell: (b) => <Link className="font-semibold text-accent-text underline-offset-2 hover:underline" href={`/importar/${b.id}`}>{b.filename}</Link> },
    { key: 'status', header: 'Situação', cell: (b) => <StatusChip status={b.status} /> },
    { key: 'kind', header: 'Tipo', cell: (b) => KIND[b.kind] ?? b.kind },
    { key: 'sum', header: 'Conteúdo', cell: (b) => (b.kind === 'rotas' && typeof b.summary.routes === 'number' ? `${b.summary.routes} rotas` : b.kind === 'movimento' && typeof b.summary.registros === 'number' ? `${b.summary.registros} atendimentos` : b.kind === 'produtores' && typeof b.summary.created === 'number' ? `${b.summary.created + (b.summary.updated ?? 0) + (b.summary.unchanged ?? 0)} produtores` : '—') },
    { key: 'avisos', header: 'Avisos', cell: (b) => (b.issues.aviso || b.issues.erro ? `${b.issues.erro ? `${b.issues.erro} erro(s), ` : ''}${b.issues.aviso} aviso(s)` : 'nenhum') },
    { key: 'at', header: 'Enviado em', cell: (b) => fmtDateTime(b.createdAt) ?? '—' },
  ];

  return (
    <>
      <PageHeader eyebrow="Importação" title="Envios" action={<LinkButton href="/importar">Enviar arquivo</LinkButton>} />
      {ok === 'descartado' && <div className="mb-4"><Alert variant="success">Envio descartado.</Alert></div>}
      {!hasDb ? (
        <Alert variant="warning" title="Sem banco de dados.">O histórico de envios fica no banco; na prévia não há envios.</Alert>
      ) : rows.length === 0 ? (
        <EmptyState icon={Inbox} title="Nenhum envio ainda" action={<LinkButton href="/importar">Enviar o primeiro arquivo</LinkButton>}>
          Cada arquivo enviado aparece aqui, com a conferência, para aplicar, arquivar ou restaurar.
        </EmptyState>
      ) : (
        <DataTable caption="Envios" columns={columns} rows={rows} rowKey={(b) => b.id} />
      )}
    </>
  );
}
