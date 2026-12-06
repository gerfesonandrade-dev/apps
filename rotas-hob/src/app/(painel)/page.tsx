import type { Metadata } from 'next';
import { Alert } from '@/components/ui/Alert';
import { StatTile } from '@/components/ui/StatTile';
import { fmtDate, ageInDays, STALE_DAYS } from '@/lib/bot/format';
import { getData } from '@/lib/data';
import { requirePanelUser } from '@/lib/panel';

export const metadata: Metadata = { title: 'Início' };

export default async function Inicio({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { erro } = await searchParams;
  await requirePanelUser();
  const s = await getData().stats();
  const age = ageInDays(s.dataAsOf, Date.now());
  const date = fmtDate(s.dataAsOf);
  const stale = age !== undefined && age > STALE_DAYS;
  return (
    <>
      <h1 className="mb-4 font-display text-xl">Início</h1>
      {erro === 'permissao' && (
        <div className="mb-4"><Alert variant="warning" title="Sem permissão.">Essa tela é só para administradores.</Alert></div>
      )}
      {date ? (
        <Alert variant={stale ? 'warning' : 'info'} title={stale ? `Dados com ${age} dias.` : `Dados de ${date}.`}>
          {stale ? 'Envie um novo export do SmartQuestion.' : 'Último envio aplicado.'}
        </Alert>
      ) : (
        <Alert variant="warning" title="Ainda não há dados.">Envie o primeiro arquivo de produtores ou rotas.</Alert>
      )}
      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Produtores ativos" value={String(s.producers)} detail={`${s.producersWithoutValidLocation} sem coordenada válida`} />
        <StatTile label="Rotas vigentes" value={s.routes ? String(s.routes) : '—'} detail={s.routes ? undefined : 'rotas chegam no marco M2'} />
        <StatTile label="Último envio" value={date ?? '—'} />
        <StatTile label="Idade dos dados" value={age === undefined ? '—' : age === 0 ? 'hoje' : `${age} ${age === 1 ? 'dia' : 'dias'}`} detail={stale ? 'desatualizado' : 'atualizado'} />
      </div>
    </>
  );
}
