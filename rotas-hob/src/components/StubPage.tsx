import { Hammer } from 'lucide-react';
import { Card } from './ui/Card';
import { EmptyState } from './ui/EmptyState';
import { PageHeader } from './ui/PageHeader';

export function StubPage({ id, title, milestone, children, features }: { id: string; title: string; milestone: string; children: React.ReactNode; features: string[] }) {
  return (
    <>
      <PageHeader eyebrow={`Tela ${id} · chega no marco ${milestone}`} title={title} />
      <Card>
        <EmptyState icon={Hammer} title="Em construção">
          {children}
        </EmptyState>
        <p className="mt-4 text-sm text-text-muted">Funcionalidades previstas: {features.join(', ')}.</p>
      </Card>
    </>
  );
}
