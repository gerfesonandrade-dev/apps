import Link from 'next/link';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const base =
  'inline-flex items-center justify-center gap-2 rounded-md border border-transparent font-semibold text-sm transition-colors duration-fast ease-hob disabled:opacity-50 disabled:cursor-not-allowed';
const variants: Record<Variant, string> = {
  primary: 'bg-accent text-on-accent hover:bg-accent-hover',
  secondary: 'bg-surface-raised text-text border-border-input hover:bg-surface',
  ghost: 'bg-transparent text-accent-text hover:bg-accent-subtle',
  danger: 'bg-danger text-on-danger hover:opacity-90',
};
const sizes: Record<Size, string> = {
  sm: 'min-h-[2rem] px-3',
  md: 'min-h-touch px-4',
  lg: 'min-h-[52px] px-5',
};

export const buttonClass = (variant: Variant = 'primary', size: Size = 'md') =>
  `${base} ${variants[variant]} ${sizes[size]}`;

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

/** O rótulo permanece durante o carregamento (aria-busy), nunca vira só um spinner. */
export function Button({ variant, size, loading, children, className = '', disabled, ...rest }: Props) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`${buttonClass(variant, size)} ${className}`}
    >
      {loading && (
        <span aria-hidden className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent" />
      )}
      {children}
    </button>
  );
}

export function LinkButton({
  href, variant, size, children, className = '',
}: { href: string; variant?: Variant; size?: Size; children: ReactNode; className?: string }) {
  return (
    <Link href={href} className={`${buttonClass(variant, size)} ${className}`}>
      {children}
    </Link>
  );
}
