import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';
import { requireAdmin } from '@/lib/panel';

export const metadata: Metadata = { title: 'Enviar arquivos' };

export default async function Page() {
  await requireAdmin();
  return (
    <StubPage id="S03" title="Enviar arquivos" milestone="M3" features={["F-031", "F-036", "F-037", "F-038"]}>
      Aqui o administrador envia o ZIP ou KML e confere antes de aplicar.
    </StubPage>
  );
}
