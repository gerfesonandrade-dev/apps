import { UserX } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { LinkButton } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';

export default function NotFound() {
  return (
    <>
    <PageHeader eyebrow="Cadastro" title="Produtor" />
    <EmptyState icon={UserX} title="Produtor não encontrado" action={<LinkButton href="/produtores" variant="secondary">Voltar para a lista</LinkButton>}>
      Ele pode ter sido apagado ou o link está errado.
    </EmptyState>
    </>
  );
}
