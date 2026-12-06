import Image from 'next/image';

/** Ícone da marca + nome em texto (assim o nome fica legível no tema claro e no escuro). */
export function Logo({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 whitespace-nowrap ${className}`}>
      <Image src="/brand/icone-192.png" alt="" width={size} height={size} priority />
      <span className="font-display text-lg leading-none text-text">
        Rotas <span className="rounded-sm bg-accent px-1.5 py-0.5 text-on-accent">Hob</span>
      </span>
      <span className="sr-only">ROTAS HOB</span>
    </span>
  );
}
