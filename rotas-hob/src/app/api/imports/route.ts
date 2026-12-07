import { NextResponse } from 'next/server';
import { getSql } from '@/lib/db';
import { getData } from '@/lib/data';
import { alertAdmins } from '@/lib/bot/alert';
import { reportImportFailure } from '@/lib/import/failure';
import { BatchError, createBatch } from '@/lib/import/batches';
import { MAX_UPLOAD_BYTES, unpackUpload, UploadError } from '@/lib/import/upload';
import { getPanelUser, sameOrigin } from '@/lib/panel';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Recebe o arquivo do painel (corpo cru; nome em X-Filename; X-Encoding: gzip quando o navegador
 * comprimiu o KML). Só administrador. Cria um envio "conferido": nada vigente muda até aplicar.
 */
export async function POST(req: Request) {
  if (!(await sameOrigin(req))) return NextResponse.json({ erro: 'Origem não permitida.' }, { status: 403 });
  const user = await getPanelUser();
  if (!user) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo pelo bot.' }, { status: 401 });
  if (user.role !== 'admin') return NextResponse.json({ erro: 'Só administradores enviam arquivos.' }, { status: 403 });
  if (!process.env.DATABASE_URL) return NextResponse.json({ erro: 'A importação precisa do banco de dados configurado (DATABASE_URL).' }, { status: 503 });

  const tooBig = () => NextResponse.json({ erro: 'Arquivo grande demais para enviar. O limite é de 4 MB já comprimido.' }, { status: 413 });
  if (Number(req.headers.get('content-length') ?? 0) > MAX_UPLOAD_BYTES) return tooBig();
  const body = new Uint8Array(await req.arrayBuffer());
  if (body.length > MAX_UPLOAD_BYTES) return tooBig();

  let filename = 'envio.kml';
  try {
    const raw = decodeURIComponent(req.headers.get('x-filename') ?? '');
    const base = raw.split(/[\\/]/).pop()?.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200);
    if (base) filename = base;
  } catch { /* nome malformado: fica o padrão */ }

  try {
    const { kmls, raw, csv } = unpackUpload(filename, body, { gzip: req.headers.get('x-encoding') === 'gzip' });
    // data dos dados: só vale para produtores (o KML não traz); vazio ou inválido = hoje
    const d = req.headers.get('x-data-date') ?? '';
    const asOf = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00-03:00`) : undefined;
    if (asOf && (Number.isNaN(asOf.getTime()) || asOf.getTime() > Date.now() + 86_400_000)) {
      return NextResponse.json({ erro: 'A data dos dados não pode ser no futuro.' }, { status: 400 });
    }
    const { id } = await createBatch(getSql(), { filename, kmls, raw, ...(csv !== undefined ? { csv } : {}), uploadedBy: user.id, ...(asOf ? { dataAsOf: asOf } : {}) });
    return NextResponse.json({ id });
  } catch (e) {
    if (e instanceof BatchError) return NextResponse.json({ erro: e.message, id: e.batchId }, { status: 409 });
    if (e instanceof UploadError) return NextResponse.json({ erro: e.message }, { status: 400 });
    console.error('importação falhou:', (e as Error).name); // sem a mensagem: pode ter dado do arquivo
    await reportImportFailure(getData(), { stage: 'conferir', error: e, actorId: user.id }, alertAdmins);
    return NextResponse.json({ erro: 'Não foi possível conferir o arquivo. Tente de novo e, se repetir, avise o suporte.' }, { status: 500 });
  }
}
