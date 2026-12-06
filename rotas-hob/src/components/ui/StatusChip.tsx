import { AlertTriangle, Archive, Check, CheckCheck, Clock, Info, Loader2, XCircle, Ban, type LucideIcon } from 'lucide-react';

// Status SEMPRE com ícone e texto: nunca só cor (daltonismo, sol forte).
const MAP = {
  pendente: { tone: 'warn', icon: Clock },
  ativo: { tone: 'ok', icon: Check },
  revogado: { tone: 'bad', icon: Ban },
  enviado: { tone: 'neutral', icon: Clock },
  conferindo: { tone: 'accent', icon: Loader2 },
  conferido: { tone: 'accent', icon: Check },
  aplicado: { tone: 'ok', icon: CheckCheck },
  arquivado: { tone: 'neutral', icon: Archive },
  falhou: { tone: 'bad', icon: XCircle },
  erro: { tone: 'bad', icon: XCircle },
  aviso: { tone: 'warn', icon: AlertTriangle },
  info: { tone: 'accent', icon: Info },
  'sem mapa': { tone: 'warn', icon: AlertTriangle },
  'com mapa': { tone: 'ok', icon: Check },
} as const satisfies Record<string, { tone: string; icon: LucideIcon }>;

const TONE = {
  ok: 'bg-success-subtle text-on-success-subtle',
  warn: 'bg-warning-subtle text-on-warning-subtle',
  bad: 'bg-danger-subtle text-on-danger-subtle',
  accent: 'bg-accent-subtle text-on-accent-subtle',
  neutral: 'bg-surface text-text border border-border',
} as const;

export type Status = keyof typeof MAP;
export type Tone = keyof typeof TONE;

/** Chip livre (ícone + texto) para estados que não são do ciclo de envio, como rota em curso. */
export function Chip({ tone, icon: Icon, children }: { tone: Tone; icon: LucideIcon; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-sm px-2 py-0.5 text-xs font-medium ${TONE[tone]}`}>
      <Icon aria-hidden size={14} />
      {children}
    </span>
  );
}

export function StatusChip({ status }: { status: Status }) {
  const { tone, icon: Icon } = MAP[status];
  return (
    <span className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-medium ${TONE[tone]}`}>
      <Icon aria-hidden size={14} />
      {status}
    </span>
  );
}
