import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';
import { requireAdmin } from '@/lib/panel';

export const metadata: Metadata = { title: 'Configurações' };

export default async function Page() {
  await requireAdmin();
  return (
    <StubPage id="S13" title="Configurações" milestone="M5" features={["F-047"]}>
      Tempo de sessão do PIN e tamanho da página da busca.
    </StubPage>
  );
}
