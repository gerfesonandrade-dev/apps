'use server';
import { redirect } from 'next/navigation';
import { getSql } from '@/lib/db';
import { applyBatch, archiveBatch, BatchError, discardBatch, restoreBatch } from '@/lib/import/batches';
import { requireAdmin } from '@/lib/panel';

/** Roda a ação e volta para a tela com um código de resultado (nunca texto livre na URL). */
async function run(formData: FormData, doit: (id: string, actor: string) => Promise<unknown>, ok: (id: string) => string): Promise<never> {
  const user = await requireAdmin();
  const id = String(formData.get('id') ?? '');
  let to: string;
  try {
    await doit(id, user.id);
    to = ok(id);
  } catch (e) {
    if (e instanceof BatchError) to = `/importar/${encodeURIComponent(id)}?erro=${e.code}`;
    else {
      console.error('ação de envio falhou:', (e as Error).name); // sem a mensagem: pode ter dado do arquivo
      to = `/importar/${encodeURIComponent(id)}?erro=falha`;
    }
  }
  redirect(to);
}

export async function aplicarEnvio(formData: FormData) {
  return run(formData, (id, actor) => applyBatch(getSql(), id, actor), (id) => `/importar/${encodeURIComponent(id)}?ok=aplicado`);
}
export async function descartarEnvio(formData: FormData) {
  return run(formData, (id, actor) => discardBatch(getSql(), id, actor), () => '/envios?ok=descartado');
}
export async function arquivarEnvio(formData: FormData) {
  return run(formData, (id, actor) => archiveBatch(getSql(), id, actor), (id) => `/importar/${encodeURIComponent(id)}?ok=arquivado`);
}
export async function restaurarEnvio(formData: FormData) {
  return run(formData, (id, actor) => restoreBatch(getSql(), id, actor), (id) => `/importar/${encodeURIComponent(id)}?ok=restaurado`);
}
