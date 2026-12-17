import type { Locale } from '@hl/i18n';
import i18next from 'i18next';
import ICU from 'i18next-icu';
import { catalogs } from './catalogs';
import { ensurePluralRules } from './locale';

/** The translate function the UI uses: `t('ledger.transactions.title', { count })`, plus `t.has`. */
export interface Translate {
  (key: string, values?: Record<string, string | number>): string;
  has(key: string): boolean;
}

/**
 * i18next with ICU MessageFormat (plural/select, like next-intl on web) over the shared catalogs.
 * Resources are in memory, so initialisation is synchronous.
 */
export function createI18n(locale: Locale) {
  ensurePluralRules(Intl);
  const instance = i18next.createInstance();
  void instance.use(new ICU()).init({
    lng: locale,
    fallbackLng: 'en',
    initAsync: false,
    resources: {
      en: { translation: catalogs.en },
      he: { translation: catalogs.he },
    },
    // Return the key for a missing message rather than an empty string.
    returnEmptyString: false,
    interpolation: { escapeValue: false },
  });
  return instance;
}

/** A `Translate` bound to the instance's current language. */
export function translator(instance: ReturnType<typeof createI18n>): Translate {
  const t = (key: string, values?: Record<string, string | number>) =>
    instance.t(key, { ...values }) as string;
  return Object.assign(t, { has: (key: string) => instance.exists(key) });
}
