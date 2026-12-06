import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';

export const metadata: Metadata = { title: 'Usuários' };

export default function Page() {
  return (
    <StubPage id="S06" title="Usuários" milestone="M3" features={["F-010", "F-043"]}>
      Autorizar, revogar, trocar perfil e zerar o PIN.
    </StubPage>
  );
}
