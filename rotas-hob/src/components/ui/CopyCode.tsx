'use client';
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

/** Código do produtor/rota: fonte mono e botão de copiar (o dado que a pessoa lê em voz alta). */
export function CopyCode({ code }: { code: string }) {
  const [done, setDone] = useState(false);
  return (
    <span className="inline-flex items-center gap-1">
      <code className="font-mono tabular-nums">{code}</code>
      <button
        type="button"
        aria-label={`Copiar código ${code}`}
        className="inline-flex min-h-touch min-w-touch items-center justify-center rounded-md text-text-muted hover:bg-surface"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code);
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          } catch {
            /* sem permissão da área de transferência: nada a fazer */
          }
        }}
      >
        {done ? <Check aria-hidden size={16} /> : <Copy aria-hidden size={16} />}
        <span className="sr-only" aria-live="polite">{done ? 'Copiado' : ''}</span>
      </button>
    </span>
  );
}
