'use client';

import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from './session';

const ICONS = {
  dashboard: 'M4 13h6V4H4v9Zm0 7h6v-5H4v5Zm10 0h6v-9h-6v9Zm0-16v5h6V4h-6Z',
  transactions: 'M4 6h16M4 12h16M4 18h10',
  bills: 'M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6M9 12h6',
  networth: 'M4 20h16M5 15l4-5 4 3 6-8',
  import: 'M12 4v12m0 0-4-4m4 4 4-4M5 20h14',
  settings: 'M4 8h10m4 0h2M4 16h2m4 0h10M16 5v6M8 13v6',
} as const;

export const NAV_ITEMS = [
  { key: 'dashboard', href: '/' },
  { key: 'transactions', href: '/transactions' },
  { key: 'bills', href: '/bills' },
  { key: 'networth', href: '/net-worth' },
  { key: 'import', href: '/import' },
  { key: 'settings', href: '/settings' },
] as const;

/** Whether `href` is the current page (the dashboard only on `/` itself). */
export const isActive = (pathname: string | null, href: string) =>
  href === '/' ? pathname === '/' : (pathname ?? '').startsWith(href);

/**
 * Page links. Inline in the app bar from `md`; a bottom tab bar on phones. Logical properties only,
 * so the order and the icons' side follow the document direction.
 */
export function Nav() {
  const t = useTranslations();
  const pathname = usePathname();
  const { signedIn } = useSession();
  if (!signedIn) return null;
  return (
    <nav aria-label={t('common.nav.label')} className="nav">
      {NAV_ITEMS.map(({ key, href }) => (
        <Link
          key={key}
          href={href}
          aria-current={isActive(pathname, href) ? 'page' : undefined}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={ICONS[key]} />
          </svg>
          <span>{t(`common.nav.${key}`)}</span>
        </Link>
      ))}
    </nav>
  );
}
