import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { CopyCode } from '@/components/ui/CopyCode';
import { StatusChip } from '@/components/ui/StatusChip';
import { Alert } from '@/components/ui/Alert';
import { fmtDate, liters } from '@/lib/bot/format';
import { getData } from '@/lib/data';
import { requirePanelUser } from '@/lib/panel';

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

export default async function Produtor({ params }: { params: Promise<{ id: string }> }) {
  await requirePanelUser();
  const { id } = await params;
  const p = await getData().getProducer(id);
  if (!p) notFound();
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
        <KV k="Dados de" v={fmtDate(p.dataAsOf)} />
      </dl></Card>
    </>
  );
}
