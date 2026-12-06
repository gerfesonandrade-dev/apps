'use client';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <Alert variant="error" title="Não deu para carregar os produtores.">Tente de novo. Se repetir, avise o administrador.</Alert>
      <Button variant="secondary" onClick={reset}>Tentar de novo</Button>
    </div>
  );
}
