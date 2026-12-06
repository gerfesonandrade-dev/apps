import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';

export const metadata: Metadata = { title: 'Configurações' };

export default function Page() {
  return (
    <StubPage id="S13" title="Configurações" milestone="M5" features={["F-047"]}>
      Tempo de sessão do PIN e tamanho da página da busca.
    </StubPage>
  );
}
