import { NextResponse } from 'next/server';
import { gunzipSync } from 'node:zlib';
import { getSql } from '@/lib/db';
import { getData } from '@/lib/data';
import { alertAdmins } from '@/lib/bot/alert';
import { reportImportFailure } from '@/lib/import/failure';
import { BatchError } from '@/lib/import/batch-error';
import { createMovimentoBatch } from '@/lib/import/movimento';
import { MAX_UPLOAD_BYTES, UploadError } from '@/lib/import/upload';
import { getPanelUser, sameOrigin } from '@/lib/panel';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Movimento (planilha Base de Dados). O navegador lê o .xlsm e manda os atendimentos como JSON em
 * gzip (a planilha tem ~4,5 MB, acima do limite de corpo); a macro da planilha nunca roda e nada
 * dela vai para o servidor. Só administrador. Cria um envio "conferido".
 */
export async function POST(req: Request) {
  if (!(await sameOrigin(req))) return NextResponse.json({ erro: 'Origem não permitida.' }, { status: 403 });
  const user = await getPanelUser();
  if (!user) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo pelo bot.' }, { status: 401 });
  if (user.role !== 'admin') return NextResponse.json({ erro: 'Só administradores enviam arquivos.' }, { status: 403 });
  if (!process.env.DATABASE_URL) return NextResponse.json({ erro: 'A importação precisa do banco de dados configurado (DATABASE_URL).' }, { status: 503 });

  const tooBig = () => NextResponse.json({ erro: 'Dados grandes demais para enviar. O limite é de 4 MB já comprimido; envie um período menor.' }, { status: 413 });
  if (Number(req.headers.get('content-length') ?? 0) > MAX_UPLOAD_BYTES) return tooBig();
  const body = new Uint8Array(await req.arrayBuffer());
  if (body.length > MAX_UPLOAD_BYTES) return tooBig();

  let filename = 'base_de_dados.xlsm';
  try {
    const raw = decodeURIComponent(req.headers.get('x-filename') ?? '');
    const base = raw.split(/[\\/]/).pop()?.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200);
    if (base) filename = base;
  } catch { /* nome malformado: fica o padrão */ }

  try {
    let parsed: { records?: unknown };
    try {
      const text = req.headers.get('x-encoding') === 'gzip' ? gunzipSync(body, { maxOutputLength: 120 * 1024 * 1024 }).toString('utf8') : Buffer.from(body).toString('utf8');
      parsed = JSON.parse(text) as { records?: unknown };
    } catch {
      throw new UploadError('Os dados enviados não puderam ser lidos. Tente de novo.');
    }
    if (!parsed || !Array.isArray(parsed.records)) throw new UploadError('Os dados enviados não puderam ser lidos. Tente de novo.');
    const { id } = await createMovimentoBatch(getSql(), { filename, records: parsed.records, uploadedBy: user.id });
    return NextResponse.json({ id });
  } catch (e) {
    if (e instanceof BatchError) return NextResponse.json({ erro: e.message, id: e.batchId }, { status: 409 });
    if (e instanceof UploadError) return NextResponse.json({ erro: e.message }, { status: 400 });
    console.error('importação do movimento falhou:', (e as Error).name);
    await reportImportFailure(getData(), { stage: 'conferir', error: e, actorId: user.id }, alertAdmins);
    return NextResponse.json({ erro: 'Não foi possível conferir o arquivo. Tente de novo e, se repetir, avise o suporte.' }, { status: 500 });
  }
}
