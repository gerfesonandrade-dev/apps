import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';
import { requireAdmin } from '@/lib/panel';

export const metadata: Metadata = { title: 'Usuários' };

export default async function Page() {
  await requireAdmin();
  return (
    <StubPage id="S06" title="Usuários" milestone="M3" features={["F-010", "F-043"]}>
      Autorizar, revogar, trocar perfil e zerar o PIN.
    </StubPage>
  );
}
