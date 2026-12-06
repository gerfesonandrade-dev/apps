'use server';
import { redirect } from 'next/navigation';
import { getData } from '@/lib/data';
import { requireAdmin } from '@/lib/panel';
import { parseSettingsForm } from '@/lib/settings';

/** Salva tudo ou nada; o resultado volta na URL como código (nunca texto livre). */
export async function salvarConfig(formData: FormData) {
  const admin = await requireAdmin();
  const parsed = parseSettingsForm(formData);
  if (!parsed.ok) redirect(`/config?r=invalido&campo=${encodeURIComponent(parsed.field)}`);
  try {
    await getData().saveSettings(admin.id, parsed.values);
  } catch (e) {
    console.error('salvar configurações falhou:', (e as Error).name);
    redirect('/config?r=falha');
  }
  redirect('/config?r=salvo');
}
