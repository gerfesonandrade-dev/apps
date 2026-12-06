import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';
import { requirePanelUser } from '@/lib/panel';

export const metadata: Metadata = { title: 'Rota' };

export default async function Page() {
  await requirePanelUser();
  return (
    <StubPage id="S09" title="Rota" milestone="M2" features={["F-027", "F-028", "F-029"]}>
      Resumo da rota, paradas em sequência e download do KML original.
    </StubPage>
  );
}
