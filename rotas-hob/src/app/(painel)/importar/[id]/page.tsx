import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft, CircleMinus, Pencil, Plus, type LucideIcon } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatTile } from '@/components/ui/StatTile';
import { Chip, StatusChip } from '@/components/ui/StatusChip';
import { fmtDateTime } from '@/lib/bot/format';
import { getSql } from '@/lib/db';
import { getBatch, type BatchDetail } from '@/lib/import/batches';
import { requireAdmin } from '@/lib/panel';
import { aplicarEnvio, arquivarEnvio, descartarEnvio, restaurarEnvio } from './actions';

export const metadata: Metadata = { title: 'Conferência do envio' };
export const dynamic = 'force-dynamic';

const ERROS: Record<string, string> = {
  estado: 'Este envio não está mais nessa situação. Atualize a página para ver como ele está agora.',
  erros: 'O envio tem erros que impedem a aplicação. Corrija o arquivo e envie de novo.',
  arquivo: 'O arquivo deste envio não está mais guardado. Envie de novo.',
  tipo: 'Este tipo de envio não pode ser aplicado pelo painel.',
  nao_encontrado: 'Envio não encontrado.',
  falha: 'Algo deu errado e nada foi alterado. Tente de novo; se repetir, avise o suporte.',
};
const OK: Record<string, string> = {
  aplicado: 'Envio aplicado. Já vale no painel e no bot.',
  arquivado: 'Envio arquivado. Voltou a valer a versão anterior.',
  restaurado: 'Envio restaurado. Os dados dele voltaram a valer.',
};
const CHANGE: Record<string, { tone: 'ok' | 'accent' | 'neutral'; text: string; icon: LucideIcon }> = {
  novo: { tone: 'ok', text: 'novo', icon: Plus },
  alterado: { tone: 'accent', text: 'alterado', icon: Pencil },
  ausente_no_envio: { tone: 'neutral', text: 'ausente no envio', icon: CircleMinus },
};
const ENTITY: Record<string, string> = { rota: 'Rota', apoio: 'Apoio', coordenada: 'Coordenada de produtor', produtor: 'Produtor' };
const n = (v: unknown) => (typeof v === 'number' ? new Intl.NumberFormat('pt-BR').format(v) : '0');

type ChangeRow = BatchDetail['changeList'][number];

function detail(c: ChangeRow): string {
  const a = (c.after ?? {}) as Record<string, unknown>;
  if (c.entity === 'rota' && c.change !== 'ausente_no_envio') {
    const parts = [`${a.paradas ?? 0} paradas`];
    if (typeof a.distanciaKm === 'number') parts.push(`${a.distanciaKm} km`);
    return parts.join(' · ');
  }
  if (typeof a.lat === 'number' && typeof a.lon === 'number') return `${a.lat}, ${a.lon}`;
  if (c.entity === 'produtor') {
    const b = (c.before ?? {}) as Record<string, unknown>;
    const nm = (x: Record<string, unknown>) => [x.name, x.city].filter((v) => typeof v === 'string' && v).join(' · ');
    return c.change === 'alterado' && nm(b) ? `${nm(b)} → ${nm(a)}` : nm(a);
  }
  return '';
}

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string; ok?: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const { erro, ok } = await searchParams;
  if (!process.env.DATABASE_URL) notFound();
  const b = await getBatch(getSql(), id);
  if (!b) notFound();
  const s = b.summary;
  const isRoutes = b.kind === 'rotas';
  const isProducers = b.kind === 'produtores';
  const isMov = b.kind === 'movimento';
  const dia = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : '—');
  const dataAsOf = typeof s.dataAsOf === 'string' ? s.dataAsOf : undefined;
  const truncated = b.changeList.length < Object.values(b.changeTotals).reduce((a, x) => a + x, 0);

  const changeCols: Column<ChangeRow>[] = [
    { key: 'ref', header: 'Item', primary: true, cell: (c) => <span><span className="text-text-muted">{ENTITY[c.entity] ?? c.entity} </span><code className="font-mono tabular-nums">{c.ref}</code></span> },
    { key: 'change', header: 'Mudança', cell: (c) => { const m = CHANGE[c.change]; return m ? <Chip tone={m.tone} icon={m.icon}>{m.text}</Chip> : c.change; } },
    { key: 'det', header: 'Detalhe', cell: (c) => detail(c) || <span aria-label="sem detalhe">—</span> },
  ];

  return (
    <>
      <Link href="/envios" className="mb-3 inline-flex min-h-touch items-center gap-1 text-sm text-accent-text hover:underline">
        <ChevronLeft aria-hidden size={16} /> Envios
      </Link>
      <PageHeader eyebrow={b.status === 'conferido' ? 'Conferência do envio' : 'Envio'} title={b.filename}>
        <p className="mb-0 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text-muted">
          <StatusChip status={b.status} />
          <span>Enviado em {fmtDateTime(b.createdAt)}</span>
          {b.appliedAt && <span>Aplicado em {fmtDateTime(b.appliedAt)}</span>}
        </p>
      </PageHeader>

      <div className="mb-4 flex flex-col gap-3">
        {erro && <Alert variant="error">{ERROS[erro] ?? ERROS.falha}</Alert>}
        {ok && OK[ok] && <Alert variant="success">{OK[ok]}</Alert>}
        {b.status === 'conferido' && b.issues.aviso > 0 && (
          <Alert variant="warning" title={`${b.issues.aviso} aviso(s).`}>Leia abaixo antes de aplicar. Avisos não impedem a aplicação.</Alert>
        )}
      </div>

      {isRoutes && (
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <StatTile label="Rotas no arquivo" value={n(s.routes)} />
          <StatTile label="Novas" value={n(s.novas)} />
          <StatTile label="Alteradas" value={n(s.alteradas)} />
          <StatTile label="Sem mudança" value={n(s.iguais)} />
          <StatTile label="Ausentes no envio" value={n(s.ausentes)} detail="continuam como estão" />
          <StatTile label="Paradas" value={n(s.paradas)} />
        </div>
      )}

      {isProducers && (
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <StatTile label="Produtores no arquivo" value={n(s.produtores)} detail={s.inativos ? `${n(s.inativos)} sem fornecer (somem da busca)` : undefined} />
          <StatTile label="Novos" value={n(s.novos)} />
          <StatTile label="Alterados" value={n(s.alterados)} />
          <StatTile label="Sem mudança" value={n(s.iguais)} />
          <StatTile label="Coordenadas novas" value={n(s.coordenadasNovas)} detail={s.coordenadasInvalidas ? `${n(s.coordenadasInvalidas)} fora da faixa` : undefined} />
          <StatTile label="Apagados (LGPD)" value={n(s.apagadosLgpd)} detail="pulados" />
        </div>
      )}

      {isMov && (
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <StatTile label="Atendimentos" value={n(s.registros)} detail={`${dia(s.periodoInicio)} a ${dia(s.periodoFim)}`} />
          <StatTile label="Coletas" value={n(s.coletas)} detail={s.litros ? `${n(s.litros)} L` : undefined} />
          <StatTile label="Pré coletas" value={n(s.preColetas)} />
          <StatTile label="Não coletas" value={n(s.naoColetas)} />
          <StatTile label="Novos" value={n(s.novos)} />
          <StatTile label="Já existentes" value={n(s.atualizados)} detail="são atualizados" />
        </div>
      )}

      <Card title="O que fazer" id="acoes" className="mb-4">
        {b.status === 'conferido' && (
          <div className="flex flex-col gap-3">
            <p className="m-0 text-sm">
              {isMov
                ? <>Nada mudou ainda. Ao aplicar, {n(s.novos)} atendimento(s) novo(s) entram e {n(s.atualizados)} já existente(s) são atualizados. O movimento aparece na ficha de cada produtor e é guardado por 120 dias.</>
                : isProducers
                ? <>Nada mudou ainda. Ao aplicar, {n(s.novos)} produtor(es) novo(s) e {n(s.alterados)} alterado(s) passam a valer{dataAsOf ? <>, com data dos dados {fmtDateTime(dataAsOf)?.slice(0, 10)}</> : null}, e o estado atual fica guardado para arquivar depois.</>
                : <>Nada mudou ainda. Ao aplicar, {n(s.novas)} rota(s) nova(s) e {n(s.alteradas)} alterada(s) passam a valer, e as versões atuais ficam guardadas.</>}
            </p>
            <div className="flex flex-wrap gap-3">
              {b.issues.erro === 0 && (
                <form action={aplicarEnvio}><input type="hidden" name="id" value={b.id} /><Button type="submit">Aplicar envio</Button></form>
              )}
              <form action={descartarEnvio}><input type="hidden" name="id" value={b.id} /><Button type="submit" variant="secondary">Descartar envio</Button></form>
            </div>
          </div>
        )}
        {b.status === 'aplicado' && (
          <div className="flex flex-col gap-3">
            <p className="m-0 text-sm">
              {isRoutes && s.aplicado
                ? `Aplicado: ${n(s.aplicado.novas)} nova(s), ${n(s.aplicado.alteradas)} alterada(s), ${n(s.aplicado.iguais)} sem mudança.`
                : isMov && s.aplicado
                  ? `Aplicado: ${n(s.aplicado.novos)} novo(s), ${n(s.aplicado.atualizados)} atualizado(s)${s.aplicado.pulados ? `, ${n(s.aplicado.pulados)} pulado(s)` : ''}.`
                  : isProducers && s.created !== undefined
                  ? `Aplicado: ${n(s.created)} novo(s), ${n(s.updated)} alterado(s), ${n(s.unchanged)} sem mudança.`
                  : 'Este envio está valendo.'}
            </p>
            <div className="flex flex-wrap items-start gap-3">
              {isRoutes && <LinkButton href="/rotas" variant="secondary">Ver as rotas</LinkButton>}
              {isProducers && <LinkButton href="/produtores" variant="secondary">Ver os produtores</LinkButton>}
              {!isMov && <details className="max-w-prose rounded-md border border-border p-3 text-sm">
                <summary className="min-h-touch cursor-pointer font-semibold leading-[var(--touch,2.75rem)]">Arquivar este envio…</summary>
                <p className="mt-2">{isProducers ? 'Os produtores e coordenadas deste envio deixam de valer e cada um volta ao estado anterior (se houver).' : 'As rotas deste envio deixam de valer e cada uma volta à versão anterior (se houver).'} Nada é apagado e dá para restaurar depois.</p>
                <form action={arquivarEnvio}><input type="hidden" name="id" value={b.id} /><Button type="submit" variant="danger">Arquivar envio</Button></form>
              </details>}
            </div>
          </div>
        )}
        {b.status === 'arquivado' && (
          <div className="flex flex-col gap-3">
            <p className="m-0 text-sm">Este envio está arquivado: {isProducers ? 'seus produtores' : 'suas rotas'} não estão valendo. Restaurar traz de volta as versões dele.</p>
            <form action={restaurarEnvio}><input type="hidden" name="id" value={b.id} /><Button type="submit">Restaurar envio</Button></form>
          </div>
        )}
        {['enviado', 'conferindo', 'falhou'].includes(b.status) && <p className="m-0 text-sm">Este envio não terminou a conferência. Descarte e envie de novo.</p>}
      </Card>

      {b.issueList.length > 0 && (
        <Card title={`Avisos e observações (${b.issueList.length})`} id="avisos" className="mb-4">
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {b.issueList.map((i, k) => (
              <li key={k} className="flex flex-wrap items-start gap-x-3 gap-y-1">
                <StatusChip status={i.severity} />
                <span className="min-w-0 flex-1 break-words text-sm">{i.message}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {b.changeList.length > 0 && (
        <section aria-labelledby="mudancas" className="mb-4">
          <h2 id="mudancas" className="mb-3 text-base font-bold">O que este envio muda</h2>
          <DataTable caption="Mudanças do envio" columns={changeCols} rows={b.changeList} rowKey={(c) => `${c.entity}|${c.ref}|${c.change}`} />
          {truncated && <p className="mt-3 text-sm text-text-muted">A lista mostra só uma parte (até 500 itens); os números no topo valem para o envio inteiro.</p>}
        </section>
      )}
    </>
  );
}
