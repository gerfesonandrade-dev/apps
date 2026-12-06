import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';

export const metadata: Metadata = { title: 'Auditoria' };

export default function Page() {
  return (
    <StubPage id="S12" title="Auditoria" milestone="M4" features={["F-046"]}>
      Quem autorizou, aplicou ou apagou o quê.
    </StubPage>
  );
}
