import type { Metadata } from 'next';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { getData } from '@/lib/data';
import { requireAdmin } from '@/lib/panel';
import { SETTING_DEFS } from '@/lib/settings';
import { salvarConfig } from './actions';

export const metadata: Metadata = { title: 'Configurações' };
export const dynamic = 'force-dynamic';

export default async function Page({ searchParams }: { searchParams: Promise<{ r?: string; campo?: string }> }) {
  await requireAdmin();
  const { r, campo } = await searchParams;
  const saved = await getData().getSettings();
  const bad = SETTING_DEFS.find((d) => d.key === campo);

  return (
    <>
      <PageHeader eyebrow="Acesso" title="Configurações">
        <p className="mb-0 mt-2 text-sm text-text-muted">Valem para o bot na próxima mensagem. Cada mudança fica na auditoria.</p>
      </PageHeader>
      <div className="mb-4 flex flex-col gap-3">
        {r === 'salvo' && <Alert variant="success">Configurações salvas.</Alert>}
        {r === 'invalido' && (
          <Alert variant="error" title="Nada foi salvo.">
            {bad ? `${bad.label}: use um número inteiro de ${bad.min} a ${bad.max}.` : 'Confira os números.'}
          </Alert>
        )}
        {r === 'falha' && <Alert variant="error">Não foi possível salvar. Tente de novo.</Alert>}
      </div>
      <Card>
        <form action={salvarConfig} className="flex flex-col gap-5">
          {SETTING_DEFS.map((d) => {
            const invalid = bad?.key === d.key;
            return (
              <div key={d.key} className="flex flex-col gap-1">
                <label htmlFor={d.key} className="text-sm font-semibold">{d.label}</label>
                <div className="flex items-center gap-2">
                  <input
                    id={d.key} name={d.key} type="number" inputMode="numeric" min={d.min} max={d.max} step={1} required
                    defaultValue={saved[d.key] ?? d.def}
                    aria-describedby={`${d.key}-ajuda`}
                    aria-invalid={invalid || undefined}
                    className="min-h-touch w-28 rounded-lg border border-border-input bg-surface-raised px-3 text-base tabular-nums"
                  />
                  <span className="text-sm text-text-muted">{d.unit}</span>
                </div>
                <p id={`${d.key}-ajuda`} className="m-0 text-sm text-text-muted">{d.help} De {d.min} a {d.max}; padrão {d.def}.</p>
              </div>
            );
          })}
          <div><Button type="submit">Salvar</Button></div>
        </form>
      </Card>
      <p className="mt-4 text-sm text-text-muted">
        A sessão do painel (8 horas) e o prazo do link de acesso (5 minutos) não mudam por aqui.
      </p>
    </>
  );
}
