import { AppShell } from '@/components/AppShell';
import { previewMode, requirePanelUser } from '@/lib/panel';

export const dynamic = 'force-dynamic';

export default async function PainelLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePanelUser();
  return <AppShell user={user} preview={previewMode()}>{children}</AppShell>;
}
