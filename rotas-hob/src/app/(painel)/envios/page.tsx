import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';
import { requireAdmin } from '@/lib/panel';

export const metadata: Metadata = { title: 'Envios' };

export default async function Page() {
  await requireAdmin();
  return (
    <StubPage id="S05" title="Envios" milestone="M3" features={["F-033", "F-034", "F-035", "F-039"]}>
      Histórico de envios, com aplicar, arquivar e restaurar.
    </StubPage>
  );
}
