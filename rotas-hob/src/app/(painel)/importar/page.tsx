import type { Metadata } from 'next';
import { Alert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import { LinkButton } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { ImportUpload } from '@/components/ImportUpload';
import { requireAdmin } from '@/lib/panel';

export const metadata: Metadata = { title: 'Enviar arquivos' };

export default async function Page() {
  await requireAdmin();
  const hasDb = !!process.env.DATABASE_URL;
  return (
    <>
      <PageHeader eyebrow="Importação" title="Enviar arquivos" action={<LinkButton href="/envios" variant="secondary">Ver envios</LinkButton>} />
      {!hasDb ? (
        <Alert variant="warning" title="Sem banco de dados.">
          A importação grava no banco. Configure <code className="font-mono">DATABASE_URL</code> para enviar arquivos; na prévia o painel só mostra dados de exemplo.
        </Alert>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Card title="Novo envio" id="novo">
            <ImportUpload />
          </Card>
          <Card title="Como funciona" id="como">
            <ol className="m-0 flex list-decimal flex-col gap-2 pl-5 text-sm">
              <li><b>Enviar.</b> O arquivo é lido e comparado com o que está valendo. Nada muda ainda.</li>
              <li><b>Conferir.</b> Você vê as rotas novas, alteradas e ausentes, e os avisos (por exemplo, coordenada fora da faixa).</li>
              <li><b>Aplicar.</b> Só então as rotas novas passam a valer no painel e no bot. Dá para arquivar o envio depois e voltar à versão anterior.</li>
            </ol>
            <p className="mb-0 mt-4 text-sm text-text-muted">
              Rotas que não vierem no arquivo continuam como estão: nada é apagado. Por enquanto o painel importa só rotas; produtores entram pelo comando de importação no servidor.
              Importe os produtores antes, para as paradas ligarem à ficha.
            </p>
          </Card>
        </div>
      )}
    </>
  );
}
