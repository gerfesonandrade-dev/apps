'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { FileUp } from 'lucide-react';
import { Button } from './ui/Button';

const MAX_BYTES = 4 * 1024 * 1024; // mesmo limite do servidor (corpo de requisição na Vercel: 4,5 MB)

/** KML solto é comprimido aqui antes de ir (o export de rotas tem ~5,6 MB e comprime para uma fração). */
async function gzip(file: File): Promise<Blob | null> {
  if (typeof CompressionStream === 'undefined') return null;
  return new Response(file.stream().pipeThrough(new CompressionStream('gzip'))).blob();
}

export function ImportUpload() {
  const router = useRouter();
  const hid = useId();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ text: string; id?: string } | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const file = new FormData(e.currentTarget).get('arquivo');
    if (!(file instanceof File) || file.size === 0) return setErr({ text: 'Escolha um arquivo .kml, .kmz, .zip ou .csv.' });
    const dataDados = String(new FormData(e.currentTarget).get('data') ?? '');
    setErr(null);
    setBusy(true);
    try {
      const isKml = /\.(kml|csv)$/i.test(file.name);
      const packed = isKml ? await gzip(file) : null;
      const body: Blob = packed ?? file;
      if (body.size > MAX_BYTES) {
        const mb = (body.size / 1048576).toFixed(1).replace('.', ',');
        return setErr({ text: `O arquivo tem ${mb} MB mesmo comprimido e o limite é 4 MB. Para produtores, envie o CSV ou um ZIP com os KMLs; para rotas, um ZIP só com o KML de rotas.` });
      }
      const res = await fetch('/api/imports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name), ...(packed ? { 'X-Encoding': 'gzip' } : {}), ...(dataDados ? { 'X-Data-Date': dataDados } : {}) },
        body,
      });
      const json = (await res.json().catch(() => ({}))) as { id?: string; erro?: string };
      if (res.ok && json.id) return router.push(`/importar/${json.id}`);
      setErr({ text: json.erro ?? 'Não foi possível enviar o arquivo.', ...(json.id ? { id: json.id } : {}) });
    } catch {
      setErr({ text: 'Falha de conexão ao enviar. Confira a internet e tente de novo.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
      <div className="flex flex-col gap-1">
        <label htmlFor={hid} className="text-sm font-semibold">Arquivo de rotas ou de produtores</label>
        <input
          id={hid} name="arquivo" type="file" accept=".kml,.kmz,.zip,.csv,application/vnd.google-earth.kml+xml,application/zip,text/csv"
          aria-describedby={`${hid}-ajuda`} aria-invalid={err ? true : undefined}
          className="min-h-touch w-full rounded-md border border-border-input bg-surface-raised p-2 text-sm file:mr-3 file:min-h-[2rem] file:rounded-md file:border-0 file:bg-accent-subtle file:px-3 file:font-semibold file:text-on-accent-subtle"
        />
        <p id={`${hid}-ajuda`} className="m-0 text-sm text-text-muted">KML do SmartQuestion com todas as rotas, o CSV do cadastro de produtores (exportação do SAP) ou KMLs de produtores num ZIP. Até 4 MB. O painel reconhece sozinho o que é. No CSV, CPF, RG, e-mail e telefone não são guardados.</p>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${hid}-data`} className="text-sm font-semibold">Data dos dados (só para produtores)</label>
        <input
          id={`${hid}-data`} name="data" type="date" max={new Date().toISOString().slice(0, 10)}
          aria-describedby={`${hid}-data-ajuda`}
          className="min-h-touch w-full max-w-[14rem] rounded-md border border-border-input bg-surface-raised px-3 text-base"
        />
        <p id={`${hid}-data-ajuda`} className="m-0 text-sm text-text-muted">Dia em que o arquivo foi exportado. Aparece como &quot;Dados de…&quot; no bot e no painel. Em branco vale hoje.</p>
      </div>
      {err && (
        <p role="alert" className="m-0 rounded-md bg-danger-subtle px-4 py-3 text-sm text-on-danger-subtle">
          {err.text}{' '}
          {err.id && <Link href={`/importar/${err.id}`} className="font-semibold underline">Abrir esse envio</Link>}
        </p>
      )}
      <div>
        <Button type="submit" loading={busy}>
          <FileUp aria-hidden size={18} />
          {busy ? 'Enviando e conferindo…' : 'Enviar e conferir'}
        </Button>
      </div>
      <p className="m-0 text-sm text-text-muted" aria-live="polite">{busy ? 'Isso pode levar alguns segundos.' : ''}</p>
    </form>
  );
}
