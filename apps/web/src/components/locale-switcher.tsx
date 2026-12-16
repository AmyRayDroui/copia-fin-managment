'use client';

import { useMutation } from '@apollo/client/react';
import { UpdateLocaleDocument } from '@hl/identity/client';
import { isLocale, type Locale } from '@hl/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { localeCookie } from '../lib/locale';
import { Segmented } from './segmented';
import { useSession } from './session';

/**
 * Switches the UI language. The cookie is the source of truth for this browser (it also works
 * signed out); when signed in the choice is saved to the user via `updateLocale` too.
 */
export function LocaleSwitcher() {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const { signedIn } = useSession();
  const [updateLocale] = useMutation(UpdateLocaleDocument);

  const choose = (next: Locale) => {
    document.cookie = localeCookie(next);
    if (signedIn)
      void updateLocale({ variables: { locale: next } }).catch(() => {});
    router.refresh();
  };

  return (
    <Segmented
      label={t('common.language.label')}
      value={isLocale(locale) ? locale : 'en'}
      options={[
        { value: 'en', label: 'EN', lang: 'en' },
        { value: 'he', label: 'עברית', lang: 'he' },
      ]}
      onChange={choose}
    />
  );
}
