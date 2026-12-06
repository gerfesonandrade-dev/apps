import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/inter';
import '@fontsource-variable/montserrat/wght-italic.css';
import '@fontsource-variable/jetbrains-mono';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'ROTAS HOB', template: '%s · ROTAS HOB' },
  description: 'Painel, monitor e bot de produtores e rotas de coleta',
  openGraph: { title: 'ROTAS HOB', description: 'Painel, monitor e bot de produtores e rotas de coleta', locale: 'pt_BR' },
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
