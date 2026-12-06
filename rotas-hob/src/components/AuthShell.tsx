import Image from 'next/image';
import type { ReactNode } from 'react';

/** Moldura das telas de entrada: faixa de marca (navy) ao lado do cartão, e acima dele no celular. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen grid-rows-[auto_1fr] bg-surface lg:grid-rows-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative flex flex-col justify-between gap-8 overflow-hidden bg-hero-bg px-6 py-8 text-on-hero lg:px-14 lg:py-14">
        <div className="brand-bar absolute inset-x-0 top-0 h-1.5" aria-hidden />
        <div className="flex items-center gap-3">
          <Image src="/brand/icone-192.png" alt="" width={44} height={44} priority />
          <p className="m-0 font-display text-xl leading-none">
            Rotas <span className="rounded-sm bg-accent px-1.5 py-0.5 text-on-accent">Hob</span>
          </p>
        </div>
        <div className="hidden lg:block">
          <p className="m-0 font-display text-3xl leading-tight">A coleta do dia,<br />as rotas e os produtores<br />no mesmo lugar.</p>
          <p className="mb-0 mt-4 max-w-sm text-sm opacity-80">Saídas, pré-coletas, produtores sem coleta e a conversa com o SmartQuestion, num painel feito para a operação.</p>
        </div>
        <p className="m-0 hidden text-xs opacity-70 lg:block">Acesso só para quem foi liberado por um administrador.</p>
      </aside>
      <main className="flex items-center justify-center px-4 py-10 lg:px-14">
        <div className="w-full max-w-md rounded-xl bg-surface-raised p-6 shadow-soft sm:p-8">{children}</div>
      </main>
    </div>
  );
}
