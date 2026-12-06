import { AlertTriangle, Ban, CheckCheck, Clock, Fuel, Hourglass, LifeBuoy, Loader2, Truck, XCircle, ArrowUp } from 'lucide-react';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/StatusChip';
import { OpenChatButton } from '@/components/TlcChat';
import type { AttendanceRow, PendingRow, RouteRow, Snapshot } from '@/lib/tlc/types';
import { liters, nf, relHours, timeOf } from './format';
import { ProgressRing } from './ProgressRing';

export function TripChip({ r }: { r: RouteRow }) {
  if (r.status === 'sem_saida') return r.overdue ? <Chip tone="bad" icon={XCircle}>Sem saída</Chip> : <Chip tone="neutral" icon={Hourglass}>Aguardando</Chip>;
  if (r.status === 'finalizada') return <Chip tone="ok" icon={CheckCheck}>Finalizada</Chip>;
  if (r.status === 'conferir') return <Chip tone="warn" icon={AlertTriangle}>Conferir</Chip>;
  return <Chip tone="accent" icon={Loader2}>Em curso</Chip>;
}

export function PunctualChip({ r }: { r: RouteRow }) {
  if (!r.punctuality) return <span className="text-text-muted">—</span>;
  const d = Math.abs(r.deltaMin ?? 0);
  const txt = d >= 60 ? `${Math.floor(d / 60)} h ${String(d % 60).padStart(2, '0')}` : `${d} min`;
  if (r.punctuality === 'atrasada') return <Chip tone="warn" icon={Clock}>Atrasada {txt}</Chip>;
  if (r.punctuality === 'antecipada') return <Chip tone="neutral" icon={ArrowUp}>Antecipada {txt}</Chip>;
  return <Chip tone="ok" icon={CheckCheck}>No horário</Chip>;
}

function Stat({ icon: Icon, label, value, detail }: { icon: typeof Truck; label: string; value: string; detail?: string }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-surface-raised p-4 shadow-soft sm:flex-row sm:items-center sm:gap-3">
      <span className="flex h-10 w-10 flex-none items-center justify-center rounded-lg bg-accent-subtle text-on-accent-subtle sm:h-11 sm:w-11"><Icon aria-hidden size={22} /></span>
      <div className="min-w-0">
        <div className="text-xs font-medium text-text-muted">{label}</div>
        <div className="text-lg font-bold tabular-nums leading-tight">{value}</div>
        {detail && <div className="text-xs text-text-muted">{detail}</div>}
      </div>
    </div>
  );
}

function departureNote(s: Snapshot) {
  const { overdue, waiting } = s.counts;
  const pl = (n: number) => `${n} rota${n > 1 ? 's' : ''}`;
  if (overdue === 0 && waiting === 0) return 'Todas as rotas já saíram.';
  const parts: string[] = [];
  if (overdue > 0) parts.push(`${pl(overdue)} sem saída registrada depois do horário`);
  if (waiting > 0) parts.push(`${pl(waiting)} aguardando o horário de saída`);
  return `${parts.join(' e ')}.`;
}

export function Hero({ s, canChat }: { s: Snapshot; canChat: boolean }) {
  const left = s.totals.producers - s.totals.collected;
  return (
    <section aria-labelledby="hero-t" className="flex flex-col gap-5 rounded-xl bg-hero-bg p-6 text-on-hero shadow-soft sm:flex-row sm:items-center">
      <div className="w-fit flex-none self-start rounded-full bg-surface-raised p-2 text-text sm:self-center"><ProgressRing pct={s.totals.pct} label={`${s.totals.pct}% dos produtores coletados`} /></div>
      <div className="min-w-0 flex-1">
        <p className="m-0 text-xs font-semibold uppercase tracking-wide opacity-80">Fechamento parcial · dia {s.planningDay}</p>
        <h2 id="hero-t" className="m-0 mt-1 font-display text-xl">{nf.format(s.totals.collected)} de {nf.format(s.totals.producers)} coletados</h2>
        <p className="m-0 mt-1 text-sm opacity-90">
          Faltam {nf.format(left)} produtores. {departureNote(s)}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {canChat && <OpenChatButton prefill="Quantos % já coletamos hoje?">Conversar com o SmartQuestion</OpenChatButton>}
          <Link href="/produtores" className="inline-flex min-h-touch items-center rounded-md border border-on-hero px-4 text-sm font-semibold hover:underline">Ver produtores</Link>
        </div>
      </div>
    </section>
  );
}

export function StatRow({ s }: { s: Snapshot }) {
  const delayed = s.counts.late;
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4">
      <Stat icon={Truck} label="Rotas que saíram" value={`${s.counts.departed} de ${s.counts.planned}`} detail={`${s.counts.inProgress} em curso · ${s.counts.finished} finalizadas`} />
      <Stat icon={Clock} label="Saídas atrasadas" value={String(delayed)} detail={`${s.counts.early} antecipadas · ${s.counts.onTime} no horário`} />
      {s.volume.collectedL !== undefined ? (
        <Stat icon={Fuel} label="Volume coletado" value={liters(s.volume.collectedL)} detail={`${s.volume.withLiters} coletas com litros · planejado ${liters(s.volume.plannedL)}`} />
      ) : (
        <Stat icon={Fuel} label="Volume planejado" value={liters(s.volume.plannedL)} detail={`média de ${liters(s.volume.perProducerL)} por produtor`} />
      )}
      <Stat icon={Ban} label="Sem coleta há 48 h ou mais" value={String(s.over48Total)} detail={`${s.over72Total} com 72 h ou mais`} />
    </div>
  );
}

export function RoutesTable({ s }: { s: Snapshot }) {
  return (
    <Card title="Saída de rotas" id="rotas" action={<span className="text-xs text-text-muted">{s.counts.departed} de {s.counts.planned} saíram</span>}>
      <ul aria-label="Saída de rotas de hoje" className="m-0 list-none space-y-3 p-0 md:hidden">
        {s.routes.map((r) => (
          <li key={r.route} className="rounded-lg bg-surface p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold tabular-nums">{r.route}</span>
              <TripChip r={r} />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
              <span>Previsto <span className="font-semibold tabular-nums text-text">{r.plannedDeparture}</span></span>
              <span>Saída <span className="font-semibold tabular-nums text-text">{r.departedAt ?? '—'}</span></span>
              {r.vehicle && <span className="font-mono">{r.vehicle}</span>}
            </div>
            {r.punctuality && <div className="mt-2"><PunctualChip r={r} /></div>}
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto md:block" role="region" aria-label="Tabela de saída de rotas, role para o lado se precisar" tabIndex={0}>
        <table className="w-full min-w-[620px] text-sm">
          <caption className="sr-only">Saída de rotas de hoje: previsto, saída real, situação e veículo</caption>
          <thead>
            <tr className="border-b border-border text-left text-xs font-semibold text-text-muted">
              <th scope="col" className="py-2 pr-3">Rota</th>
              <th scope="col" className="py-2 pr-3">Previsto</th>
              <th scope="col" className="py-2 pr-3">Saída</th>
              <th scope="col" className="py-2 pr-3">Pontualidade</th>
              <th scope="col" className="py-2 pr-3">Situação</th>
              <th scope="col" className="py-2 pr-3">Veículo</th>
              <th scope="col" className="py-2 text-right">Prod.</th>
            </tr>
          </thead>
          <tbody>
            {s.routes.map((r) => (
              <tr key={r.route} className="border-b border-border last:border-0">
                <th scope="row" className="py-2.5 pr-3 text-left font-semibold tabular-nums">{r.route}</th>
                <td className="py-2.5 pr-3 tabular-nums">{r.plannedDeparture}</td>
                <td className="py-2.5 pr-3 tabular-nums">{r.departedAt ?? '—'}</td>
                <td className="py-2.5 pr-3"><PunctualChip r={r} /></td>
                <td className="py-2.5 pr-3"><TripChip r={r} /></td>
                <td className="py-2.5 pr-3 font-mono text-xs">{r.vehicle ?? '—'}</td>
                <td className="py-2.5 text-right tabular-nums">{r.producers}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="m-0 rounded-md bg-surface px-3 py-4 text-center text-sm text-text-muted">{children}</p>;
}

export function LastCollections({ s }: { s: Snapshot }) {
  return (
    <Card title="Últimas coletas" id="ult">
      {s.lastCollections.length === 0 ? <Empty>Nenhuma coleta lida hoje ainda.</Empty> : (
        <ul className="m-0 list-none space-y-3 p-0">
          {s.lastCollections.map((c) => (
            <li key={`${c.code}-${c.at}`} className="flex items-center gap-3">
              <span className="w-12 flex-none text-sm font-semibold tabular-nums">{timeOf(c.at)}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium" title={c.name}>{c.name ?? 'Produtor'}</div>
                <div className="truncate text-xs text-text-muted"><span className="font-mono">{c.code}</span>{c.route ? ` · rota ${c.route}` : ''}</div>
              </div>
              {c.liters !== undefined && <span className="flex-none text-xs font-semibold tabular-nums">{liters(c.liters)}</span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function AttList({ rows, kind, reasons }: { rows: AttendanceRow[]; kind: 'PC' | 'NC'; reasons: boolean }) {
  if (rows.length === 0) return <Empty>Nenhuma {kind === 'PC' ? 'pré-coleta' : 'não coleta'} hoje.</Empty>;
  return (
    <ul className="m-0 list-none space-y-3 p-0">
      {rows.slice(0, 6).map((r) => (
        <li key={`${r.code}-${r.at}`} className="text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate font-medium">{r.name ?? r.code}</span>
            <span className="flex-none text-xs tabular-nums text-text-muted">{timeOf(r.at)}</span>
          </div>
          <div className="truncate text-xs text-text-muted">
            <span className="font-mono">{r.code}</span>{r.route ? ` · rota ${r.route}` : ''}
          </div>
          {reasons && <div className="mt-0.5 text-xs">Motivo: {r.reason ?? <span className="text-text-muted">não informado</span>}</div>}
        </li>
      ))}
      {rows.length > 6 && <li className="text-xs text-text-muted">e mais {rows.length - 6}</li>}
    </ul>
  );
}

export function PcNc({ s }: { s: Snapshot }) {
  return (
    <Card title="PC e NC do dia" id="pcnc" action={<span className="text-xs text-text-muted">{s.pc.length} PC · {s.nc.length} NC</span>}>
      <div className="space-y-5">
        <div><h3 className="m-0 mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">Pré-coletas</h3><AttList rows={s.pc} kind="PC" reasons={s.reasonsAvailable} /></div>
        <div><h3 className="m-0 mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">Não coletas</h3><AttList rows={s.nc} kind="NC" reasons={s.reasonsAvailable} /></div>
        {!s.reasonsAvailable && (s.pc.length > 0 || s.nc.length > 0) && (
          <p className="m-0 rounded-md bg-warning-subtle px-3 py-2 text-xs text-on-warning-subtle">
            O SmartQuestion ainda não envia o motivo de PC e NC. Ele aparece aqui assim que a API passar a entregá-lo.
          </p>
        )}
      </div>
    </Card>
  );
}

export function Over48({ s }: { s: Snapshot }) {
  const rows: PendingRow[] = s.over48;
  return (
    <Card title="Sem coleta há 48 h ou mais" id="o48" action={<span className="text-xs font-semibold tabular-nums">{s.over48Total}</span>}>
      {rows.length === 0 ? <Empty>Ninguém passou de 48 h sem coleta.</Empty> : (
        <ul className="m-0 list-none space-y-3 p-0">
          {rows.map((p) => (
            <li key={p.code} className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium" title={p.name}>{p.name}</div>
                <div className="truncate text-xs text-text-muted"><span className="font-mono">{p.code}</span>{p.route ? ` · rota ${p.route}` : ''}</div>
              </div>
              <Chip tone={p.hours >= 72 ? 'bad' : 'warn'} icon={Clock}>{relHours(p.hours)}</Chip>
            </li>
          ))}
        </ul>
      )}
      {s.over48Total > rows.length && <p className="m-0 mt-3 text-xs text-text-muted">Mostrando os {rows.length} mais antigos de {s.over48Total}. Para a lista completa, pergunte à TLC: /pendentes.</p>}
    </Card>
  );
}

export function SosActions({ s, canChat }: { s: Snapshot; canChat: boolean }) {
  return (
    <Card title="Ações e SOS" id="sos">
      <dl className="m-0 mb-3 grid grid-cols-2 gap-3 text-sm">
        <div className="rounded-md bg-surface p-3"><dt className="text-xs text-text-muted">Ações hoje</dt><dd className="m-0 text-lg font-bold tabular-nums">{s.actionsToday}</dd></div>
        <div className="rounded-md bg-surface p-3"><dt className="text-xs text-text-muted">Rotas SOS</dt><dd className="m-0 text-lg font-bold tabular-nums">{s.sos.length}</dd></div>
      </dl>
      {s.sos.length > 0 && (
        <ul className="m-0 mb-3 list-none space-y-2 p-0 text-sm">
          {s.sos.map((r) => (
            <li key={`${r.route}-${r.vehicle}`} className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2"><LifeBuoy aria-hidden size={16} className="flex-none" /><span className="truncate font-medium">{r.route}</span></span>
              <span className="font-mono text-xs">{r.vehicle}</span>
            </li>
          ))}
        </ul>
      )}
      {canChat && <OpenChatButton prefill="/sos" variant="quiet" className="w-full">Montar rota SOS</OpenChatButton>}
    </Card>
  );
}

export function OnRoute({ s }: { s: Snapshot }) {
  return (
    <Card title="Veículos em rota" id="emrota" action={<span className="text-xs font-semibold tabular-nums">{s.onRoute.length}</span>}>
      {s.onRoute.length === 0 ? <Empty>Nenhum veículo em rota agora.</Empty> : (
        <ul className="m-0 list-none space-y-3 p-0">
          {s.onRoute.map((r) => (
            <li key={r.route} className="flex items-center gap-3">
              <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-surface"><Truck aria-hidden size={18} /></span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">Rota {r.route}</div>
                <div className="truncate text-xs text-text-muted">{r.driver ? `${r.driver} · ` : ''}<span className="font-mono">{r.vehicle}</span>{r.lastMove ? ` · última leitura ${r.lastMove.at}` : ''}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {s.onRoute.length > 0 && !s.onRoute.some((r) => r.driver) && <p className="m-0 mt-3 text-xs text-text-muted">O SmartQuestion informou só o veículo, sem o nome do motorista.</p>}
    </Card>
  );
}
