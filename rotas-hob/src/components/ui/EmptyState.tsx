import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export function EmptyState({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border-input bg-surface-raised p-8 text-center">
      <Icon aria-hidden size={28} className="text-text-muted" />
      <p className="text-lg font-semibold">{title}</p>
      {children && <p className="max-w-prose text-sm text-text-muted">{children}</p>}
      {action}
    </div>
  );
}
