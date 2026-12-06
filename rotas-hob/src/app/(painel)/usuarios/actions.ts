'use server';
import { redirect } from 'next/navigation';
import { changeUser } from '@/lib/admin/users';
import { getData } from '@/lib/data';
import { requireAdmin } from '@/lib/panel';

/** Roda a ação e volta para a lista com um código de resultado (nunca texto livre na URL). */
export async function mudarUsuario(formData: FormData) {
  const admin = await requireAdmin();
  const id = String(formData.get('id') ?? '');
  const action = String(formData.get('acao') ?? '');
  let code: string;
  try {
    code = await changeUser(getData(), admin, id, action);
  } catch (e) {
    console.error('mudança de usuário falhou:', (e as Error).name);
    code = 'falha';
  }
  redirect(`/usuarios?r=${code}`);
}
