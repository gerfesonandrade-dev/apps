import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';

export const metadata: Metadata = { title: 'Rota no mapa' };

export default function Page() {
  return (
    <StubPage id="S10" title="Rota no mapa" milestone="M4" features={["F-030"]}>
      Trajeto e paradas no mapa.
    </StubPage>
  );
}
