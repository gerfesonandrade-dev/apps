import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';

export const metadata: Metadata = { title: 'Envios' };

export default function Page() {
  return (
    <StubPage id="S05" title="Envios" milestone="M3" features={["F-033", "F-034", "F-035", "F-039"]}>
      Histórico de envios, com aplicar, arquivar e restaurar.
    </StubPage>
  );
}
