import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';

export const metadata: Metadata = { title: 'Mapa geral' };

export default function Page() {
  return (
    <StubPage id="S11" title="Mapa geral" milestone="M5" features={["F-048"]}>
      Todos os produtores e rotas no mapa.
    </StubPage>
  );
}
