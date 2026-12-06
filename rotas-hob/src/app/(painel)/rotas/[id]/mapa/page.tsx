import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';
import { requirePanelUser } from '@/lib/panel';

export const metadata: Metadata = { title: 'Rota no mapa' };

export default async function Page() {
  await requirePanelUser();
  return (
    <StubPage id="S10" title="Rota no mapa" milestone="M4" features={["F-030"]}>
      Trajeto e paradas no mapa.
    </StubPage>
  );
}
