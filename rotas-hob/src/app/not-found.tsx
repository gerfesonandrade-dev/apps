import Link from 'next/link';

/** Endereço que nem existe no site. Sem dado nenhum, então não precisa de login. */
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="m-0 text-sm text-text-muted">Erro 404</p>
      <h1 className="m-0 text-2xl font-bold">Página não encontrada</h1>
      <p className="m-0 text-text-muted">Esse endereço não existe no ROTAS HOB.</p>
      <Link href="/" className="inline-flex min-h-touch items-center rounded-md bg-accent px-4 font-semibold text-on-accent hover:bg-accent-hover">Ir para o início</Link>
    </main>
  );
}
