import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';

export const metadata: Metadata = { title: 'Rotas' };

export default function Page() {
  return (
    <StubPage id="S08" title="Rotas" milestone="M2" features={["F-025", "F-026", "F-044"]}>
      Lista das rotas vigentes, com busca por código.
    </StubPage>
  );
}
