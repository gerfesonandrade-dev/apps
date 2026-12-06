'use server';
import { redirect } from 'next/navigation';
import { getSql } from '@/lib/db';
import { EraseError, eraseProducer } from '@/lib/import/erase';
import { requireAdmin } from '@/lib/panel';

/** Apaga o produtor a pedido do titular. Só administrador e só com o código digitado de novo. */
export async function apagarProdutor(formData: FormData) {
  const admin = await requireAdmin();
  const id = String(formData.get('id') ?? '');
  const confirm = String(formData.get('codigo') ?? '');
  if (!process.env.DATABASE_URL) redirect(`/produtores/${encodeURIComponent(id)}?erro=semBanco`);
  let to: string;
  try {
    await eraseProducer(getSql(), id, admin.id, confirm);
    to = '/produtores?ok=apagado';
  } catch (e) {
    if (e instanceof EraseError) to = `/produtores/${encodeURIComponent(id)}?erro=${e.code}`;
    else {
      console.error('apagar produtor falhou:', (e as Error).name); // sem a mensagem: pode ter dado pessoal
      to = `/produtores/${encodeURIComponent(id)}?erro=falha`;
    }
  }
  redirect(to);
}
