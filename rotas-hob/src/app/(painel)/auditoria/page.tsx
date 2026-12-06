import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';
import { requireAdmin } from '@/lib/panel';

export const metadata: Metadata = { title: 'Auditoria' };

export default async function Page() {
  await requireAdmin();
  return (
    <StubPage id="S12" title="Auditoria" milestone="M4" features={["F-046"]}>
      Quem autorizou, aplicou ou apagou o quê.
    </StubPage>
  );
}
