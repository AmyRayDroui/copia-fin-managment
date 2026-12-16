'use client';

import { useTranslations } from 'next-intl';
import { useScheme } from '../lib/use-scheme';
import type { SchemePref } from '../lib/theme';
import { Segmented } from './segmented';

const icons: Record<SchemePref, string> = {
  light:
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  dark: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  system:
    'M5 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 20h8M12 16v4',
};

const icon = (s: SchemePref) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={icons[s]} />
  </svg>
);

/** Light / Dark / System. System follows the OS live; the choice is remembered in localStorage. */
export function ThemeSwitcher() {
  const t = useTranslations();
  const [scheme, setScheme] = useScheme();
  return (
    <Segmented
      label={t('common.theme.label')}
      value={scheme}
      options={[
        { value: 'light', label: t('common.theme.light'), icon: icon('light') },
        { value: 'dark', label: t('common.theme.dark'), icon: icon('dark') },
        {
          value: 'system',
          label: t('common.theme.system'),
          icon: icon('system'),
        },
      ]}
      onChange={setScheme}
    />
  );
}
