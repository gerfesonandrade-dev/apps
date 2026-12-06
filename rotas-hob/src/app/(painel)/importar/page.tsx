import type { Metadata } from 'next';
import { StubPage } from '@/components/StubPage';

export const metadata: Metadata = { title: 'Enviar arquivos' };

export default function Page() {
  return (
    <StubPage id="S03" title="Enviar arquivos" milestone="M3" features={["F-031", "F-036", "F-037", "F-038"]}>
      Aqui o administrador envia o ZIP ou KML e confere antes de aplicar.
    </StubPage>
  );
}
