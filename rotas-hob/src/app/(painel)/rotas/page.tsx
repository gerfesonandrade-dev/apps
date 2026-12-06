import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';
import { requirePanelUser } from '@/lib/panel';

export const metadata: Metadata = { title: 'Rotas' };

export default async function Page() {
  await requirePanelUser();
  return (
    <StubPage id="S08" title="Rotas" milestone="M2" features={["F-025", "F-026", "F-044"]}>
      Lista das rotas vigentes, com busca por código.
    </StubPage>
  );
}
