import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';

export const metadata: Metadata = { title: 'Conferência do envio' };

export default function Page() {
  return (
    <StubPage id="S04" title="Conferência do envio" milestone="M3" features={["F-032", "F-051"]}>
      Resultado da conferência: o que o envio muda (novos, alterados, ausentes) e os avisos, antes de aplicar.
    </StubPage>
  );
}
