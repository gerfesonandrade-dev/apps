import type { Metadata } from 'next';
import { Hero, LastCollections, OnRoute, Over48, PcNc, RoutesTable, SosActions, StatRow } from '@/components/dashboard/Panels';
import { dayOf, timeOf } from '@/components/dashboard/format';
import { Alert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import Link from 'next/link';
import { fmtDate, fmtDateTime } from '@/lib/bot/format';
import { staleness } from '@/lib/data/stale';
import { SETTING_DEFS } from '@/lib/settings';
import { recentImportFailure, STAGE_LABEL, type ImportStage } from '@/lib/import/failure';
import { getData } from '@/lib/data';
import { requirePanelUser } from '@/lib/panel';
import { getSnapshot } from '@/lib/tlc/client';

export const metadata: Metadata = { title: 'Início' };
export const dynamic = 'force-dynamic';

export default async function Inicio({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { erro } = await searchParams;
  const user = await requirePanelUser();
  const [res, stats, failure] = await Promise.all([
    getSnapshot(),
    getData().stats(),
    user.role === 'admin' ? recentImportFailure(getData(), Date.now()) : null,
  ]);
  const limit = user.role === 'admin' ? ((await getData().getSettings())['dados.alerta_dias'] ?? SETTING_DEFS.find((d) => d.key === 'dados.alerta_dias')!.def) : 0;
  const old = user.role === 'admin' ? staleness(stats.dataAsOf, Date.now(), limit) : { stale: false, days: null };
  const first = user.displayName.split(' ')[0];
  const base = fmtDate(stats.dataAsOf);

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="m-0 text-sm text-text-muted">Olá, {first}</p>
          <h1 className="m-0 font-display text-xl">Operação de hoje</h1>
        </div>
        {res.state === 'ok' && (
          <p className="m-0 text-sm text-text-muted">
            {dayOf(res.snapshot.date)} · SmartQuestion lido até {timeOf(res.snapshot.referenceAt)}
          </p>
        )}
      </div>

      {old.stale && (
        <div className="mb-4">
          <Alert variant="warning" title="Dados dos produtores desatualizados.">
            {old.days === null ? 'Ainda não há produtores no sistema.' : `A última atualização foi há ${old.days} dias (o aviso é depois de ${limit}).`}{' '}
            <Link href="/importar" className="font-semibold underline">Enviar produtores</Link>
          </Alert>
        </div>
      )}
      {failure && (
        <div className="mb-4">
          <Alert variant="error" title="Um envio falhou nos últimos 7 dias.">
            Falha em {STAGE_LABEL[(failure.etapa as ImportStage) in STAGE_LABEL ? (failure.etapa as ImportStage) : 'conferir']} de um envio, em {fmtDateTime(new Date(failure.at).toISOString())}.{' '}
            <Link href="/auditoria?grupo=importacao" className="font-semibold underline">Ver na Auditoria</Link>
          </Alert>
        </div>
      )}
      {erro === 'permissao' && <div className="mb-4"><Alert variant="warning" title="Sem permissão.">Essa tela é só para administradores.</Alert></div>}

      {res.state === 'off' && (
        <Card><Alert variant="warning" title="SmartQuestion não configurado.">Defina TLC_API_TOKEN no servidor para ver a operação do dia aqui.</Alert></Card>
      )}
      {res.state === 'error' && (
        <Alert variant="error" title="Não consegui ler o SmartQuestion agora.">{res.message}. O painel tenta de novo a cada abertura.</Alert>
      )}

      {res.state === 'ok' && (
        <div className="space-y-4">
          {res.demo && <Alert variant="warning" title="Dados de demonstração.">Sem TLC_API_TOKEN, o painel usa números fictícios.</Alert>}
          {res.snapshot.stale && <Alert variant="warning" title="Dados do SmartQuestion desatualizados.">A última leitura do SmartQuestion está antiga. Confira a extensão.</Alert>}
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0 space-y-4">
              <Hero s={res.snapshot} canChat={user.role === 'admin'} />
              <StatRow s={res.snapshot} />
              <RoutesTable s={res.snapshot} />
              <div className="grid gap-4 lg:grid-cols-2">
                <LastCollections s={res.snapshot} />
                <PcNc s={res.snapshot} />
              </div>
            </div>
            <div className="min-w-0 space-y-4">
              <Over48 s={res.snapshot} />
              <OnRoute s={res.snapshot} />
              <SosActions s={res.snapshot} canChat={user.role === 'admin'} />
            </div>
          </div>
        </div>
      )}

      <p className="mb-0 mt-6 text-xs text-text-muted">
        Cadastro de produtores: {stats.producers} ativos{base ? `, dados de ${base}` : ''}. Rotas, coletas e saídas vêm do SmartQuestion.
      </p>
    </>
  );
}
