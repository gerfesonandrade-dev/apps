import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';
import { requirePanelUser } from '@/lib/panel';

export const metadata: Metadata = { title: 'Mapa geral' };

export default async function Page() {
  await requirePanelUser();
  return (
    <StubPage id="S11" title="Mapa geral" milestone="M5" features={["F-048"]}>
      Todos os produtores e rotas no mapa.
    </StubPage>
  );
}
