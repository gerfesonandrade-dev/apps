import { AppShell } from '@/components/AppShell';
import { assertPanelEnabled } from '@/lib/panel';

export const dynamic = 'force-dynamic';

export default function PainelLayout({ children }: { children: React.ReactNode }) {
  assertPanelEnabled();
  return <AppShell>{children}</AppShell>;
}
