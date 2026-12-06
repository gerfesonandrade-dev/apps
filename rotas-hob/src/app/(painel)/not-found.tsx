import { SearchX } from 'lucide-react';
import { LinkButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';

/** Página não encontrada dentro do painel (rota, envio, produtor com id que não existe). */
export default function NotFound() {
  return (
    <>
      <PageHeader eyebrow="Erro 404" title="Página não encontrada" />
      <EmptyState icon={SearchX} title="Não encontrei o que você procura" action={<LinkButton href="/" variant="secondary">Voltar ao início</LinkButton>}>
        O link pode estar errado, ou o item foi apagado ou arquivado.
      </EmptyState>
    </>
  );
}
