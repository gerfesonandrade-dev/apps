import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';

const V = {
  info: { cls: 'bg-accent-subtle text-on-accent-subtle', Icon: Info, role: 'status' },
  success: { cls: 'bg-success-subtle text-on-success-subtle', Icon: CheckCircle2, role: 'status' },
  warning: { cls: 'bg-warning-subtle text-on-warning-subtle', Icon: AlertTriangle, role: 'status' },
  error: { cls: 'bg-danger-subtle text-on-danger-subtle', Icon: XCircle, role: 'alert' },
} as const;

export function Alert({ variant = 'info', title, children }: { variant?: keyof typeof V; title?: string; children?: ReactNode }) {
  const { cls, Icon, role } = V[variant];
  return (
    <div role={role} className={`flex gap-3 rounded-md px-4 py-3 text-sm ${cls}`}>
      <Icon aria-hidden size={20} className="mt-px flex-none" />
      <div>
        {title && <b>{title} </b>}
        {children}
      </div>
    </div>
  );
}
