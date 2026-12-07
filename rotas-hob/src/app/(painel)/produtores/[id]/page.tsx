import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { CopyCode } from '@/components/ui/CopyCode';
import { StatusChip } from '@/components/ui/StatusChip';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { attendanceSummary, fmtDate, liters } from '@/lib/bot/format';
import { getData } from '@/lib/data';
import { requirePanelUser } from '@/lib/panel';
import { apagarProdutor } from './actions';
import { liveCollectionFor, liveCollectionText } from '@/lib/tlc/live';

export const metadata: Metadata = { title: 'Produtor' };

function KV({ k, v }: { k: string; v?: React.ReactNode }) {
  const empty = v === undefined || v === null || v === '';
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-4">
      <dt className="text-sm text-text-muted sm:w-56 sm:flex-none">{k}</dt>
      <dd className="min-w-0 break-words text-base">{empty ? <span aria-label="sem informação">—</span> : v}</dd>
    </div>
  );
}

const ERRO: Record<string, string> = {
  confirmacao: 'O código digitado não confere. Nada foi apagado.',
  nao_encontrado: 'Produtor não encontrado. Nada foi apagado.',
  semBanco: 'Apagar precisa do banco de dados configurado.',
  falha: 'Não foi possível apagar. Nada foi alterado; tente de novo e, se repetir, avise o suporte.',
};

export default async function Produtor({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string }> }) {
  const me = await requirePanelUser();
  const { id } = await params;
  const { erro } = await searchParams;
  const p = await getData().getProducer(id);
  if (!p) notFound();
  const routes = await getData().getProducerRoutes(p.id);
  const live = await liveCollectionFor(p.code);
  const attendance = await getData().producerAttendance(p.code).catch(() => null);
  const mov = attendance ? attendanceSummary(attendance) : null;
  const validCount = p.locations.filter((l) => l.valid).length;
  return (
    <>
      <Link href="/produtores" className="mb-3 inline-flex min-h-touch items-center gap-1 text-sm text-accent-text hover:underline">
        <ChevronLeft aria-hidden size={16} /> Produtores
      </Link>
      <PageHeader eyebrow="Ficha do produtor" title={p.name}>
        <p className="mb-0 mt-2 flex flex-wrap items-center gap-x-4 text-sm text-text-muted">
          <span className="inline-flex items-center gap-1 whitespace-nowrap">Código <CopyCode code={p.code} /></span>
          {p.supplierCode && <span className="inline-flex items-center gap-1 whitespace-nowrap">Fornecedor <CopyCode code={p.supplierCode} /></span>}
        </p>
      </PageHeader>
      {erro && <div className="mb-4"><Alert variant="error">{ERRO[erro] ?? ERRO.falha}</Alert></div>}
      {validCount === 0 && (
        <div className="mb-4"><Alert variant="warning" title="Localização inválida no arquivo.">O mapa não está disponível para este produtor.</Alert></div>
      )}
      <Card><dl className="m-0 flex flex-col gap-3">
        <KV k="Endereço" v={p.address} />
        <KV k="Cidade" v={[p.city, p.subregionName].filter(Boolean).join(' · ')} />
        <KV k="Tipo de coleta" v={p.collectionKind} />
        <KV k="Capacidade do tanque" v={liters(p.tankCapacityL)} />
        <KV k="Volume médio" v={liters(p.avgVolumeL, 'L/dia')} />
        <KV k="Volume planejado" v={liters(p.plannedVolumeL)} />
        <KV k="Último atendimento" v={p.lastServiceAt ? `${fmtDate(p.lastServiceAt)}${p.lastServiceKind ? `, ${p.lastServiceKind.toLowerCase()}` : ''}${p.lastServiceLiters !== undefined ? ` de ${liters(p.lastServiceLiters)}` : ''}` : undefined} />
        <KV k="Supervisor de campo" v={p.fieldSupervisor?.name} />
        <KV k="Supervisor de qualidade" v={p.qualitySupervisor?.name} />
        <KV k="Coordenadas" v={
          <ul className="flex flex-col gap-1">
            {p.locations.map((l) => (
              <li key={`${l.lat},${l.lon}`} className="flex flex-wrap items-center gap-2">
                <code className="font-mono tabular-nums">{l.lat}, {l.lon}</code>
                <StatusChip status={l.valid ? 'com mapa' : 'sem mapa'} />
              </li>
            ))}
          </ul>
        } />
        {live && <KV k="Última coleta (SmartQuestion)" v={liveCollectionText(live)} />}
        <KV k="Rotas" v={routes.length ? (
          <ul className="flex flex-col gap-1">
            {routes.map((r) => (
              <li key={`${r.label}#${r.seq}`}>
                {r.routeId ? <Link href={`/rotas/${r.routeId}`} className="font-semibold underline">Rota {r.label}</Link> : <span className="font-semibold">Rota {r.label}</span>}
                {' '}<span className="text-text-muted">· parada {r.seq}</span>
              </li>
            ))}
          </ul>
        ) : undefined} />
        <KV k="Dados de" v={fmtDate(p.dataAsOf)} />
      </dl></Card>

      {mov && (
        <Card title="Movimento recente" id="movimento" className="mt-4">
          <p className="m-0 mb-2 text-sm text-text-muted">{mov.until}</p>
          <p className="m-0 mb-2 text-base">{mov.head}</p>
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
            {mov.items.map((x, k) => <li key={k} className="tabular-nums">{x}</li>)}
          </ul>
        </Card>
      )}

      {me.role === 'admin' && !!process.env.DATABASE_URL && (
        <Card title="Apagar a pedido do titular (LGPD)" id="apagar" className="mt-4">
          <details className="text-sm">
            <summary className="min-h-touch cursor-pointer font-semibold leading-[var(--touch,2.75rem)]">Apagar este produtor…</summary>
            <div className="flex flex-col gap-3 pt-2">
              <p className="m-0">
                Remove o cadastro, as coordenadas e o histórico de versões dele, anonimiza as paradas nas rotas e tira o ponto dele dos KML de rota guardados.
                O código entra numa lista de bloqueio para o produtor não voltar na próxima importação. <b>Não dá para desfazer.</b>
              </p>
              <form action={apagarProdutor} className="flex flex-col gap-3">
                <input type="hidden" name="id" value={p.id} />
                <label className="flex flex-col gap-1">
                  <span className="font-semibold">Digite o código <code className="font-mono">{p.code}</code> para confirmar</span>
                  <input name="codigo" required autoComplete="off" inputMode="numeric" pattern="\d{6,12}" className="min-h-touch w-full max-w-xs rounded-md border border-border-input bg-surface-raised px-3 text-base tabular-nums" />
                </label>
                <div><Button type="submit" variant="danger">Apagar definitivamente</Button></div>
              </form>
            </div>
          </details>
        </Card>
      )}
    </>
  );
}
