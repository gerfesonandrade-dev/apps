'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Archive, FileUp, Home, Map, MapPinned, Route, ScrollText, Settings, Users, type LucideIcon } from 'lucide-react';

export const NAV: { href: string; label: string; icon: LucideIcon; admin?: boolean }[] = [
  { href: '/', label: 'Início', icon: Home },
  { href: '/importar', label: 'Enviar', icon: FileUp, admin: true },
  { href: '/envios', label: 'Envios', icon: Archive, admin: true },
  { href: '/produtores', label: 'Produtores', icon: MapPinned },
  { href: '/rotas', label: 'Rotas', icon: Route },
  { href: '/mapa', label: 'Mapa', icon: Map },
  { href: '/usuarios', label: 'Usuários', icon: Users, admin: true },
  { href: '/auditoria', label: 'Auditoria', icon: ScrollText, admin: true },
  { href: '/config', label: 'Configurações', icon: Settings, admin: true },
];

export function NavLinks({ isAdmin, variant = 'list' }: { isAdmin: boolean; variant?: 'list' | 'rail' }) {
  const path = usePathname();
  const rail = variant === 'rail';
  return (
    <ul className={`m-0 flex list-none flex-col p-0 ${rail ? 'gap-1' : 'gap-1'}`}>
      {NAV.filter((n) => isAdmin || !n.admin).map(({ href, label, icon: Icon }) => {
        const active = href === '/' ? path === '/' : path.startsWith(href);
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={active ? 'page' : undefined}
              className={
                rail
                  ? `flex min-h-touch flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-center text-xs font-medium leading-tight ${active ? 'bg-accent-subtle text-on-accent-subtle' : 'text-text-muted hover:bg-surface hover:text-text'}`
                  : `flex min-h-touch items-center gap-3 rounded-md border-l-[3px] px-3 text-sm font-medium ${active ? 'border-accent bg-accent-subtle text-on-accent-subtle' : 'border-transparent text-text hover:bg-surface'}`
              }
            >
              <Icon aria-hidden size={rail ? 22 : 20} />
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
