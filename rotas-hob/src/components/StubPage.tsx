import { Hammer } from 'lucide-react';
import { EmptyState } from './ui/EmptyState';

export function StubPage({ id, title, milestone, children, features }: { id: string; title: string; milestone: string; children: React.ReactNode; features: string[] }) {
  return (
    <>
      <h1 className="font-display text-xl">{title}</h1>
      <p className="mb-4 text-sm text-text-muted">Tela {id} · chega no marco {milestone}</p>
      <EmptyState icon={Hammer} title="Em construção">
        {children}
      </EmptyState>
      <p className="mt-4 text-sm text-text-muted">Funcionalidades previstas: {features.join(', ')}.</p>
    </>
  );
}
