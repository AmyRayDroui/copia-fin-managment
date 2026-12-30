import { isLocale, type Locale } from '@hl/i18n';
import { REMINDER_CHOICES } from '../features/bills/lib/reminders';
import { parseScheme, SCHEME_KEY, type SchemePref } from './theme/scheme';

export const LOCALE_KEY = 'hl-locale';

/** The slice of AsyncStorage the preferences use. */
export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface StoredPrefs {
  locale: Locale | undefined;
  scheme: SchemePref;
  /** Days before a bill's due date; null = no reminders. */
  reminderDays: number | null;
}

/** Device-local preferences (the language is also saved to the user's profile when signed in). */
export async function loadPrefs(store: KeyValueStore): Promise<StoredPrefs> {
  const [locale, scheme, reminders] = await Promise.all([
    store.getItem(LOCALE_KEY),
    store.getItem(SCHEME_KEY),
    store.getItem(REMINDERS_KEY),
  ]);
  return {
    locale: locale && isLocale(locale) ? locale : undefined,
    scheme: parseScheme(scheme),
    reminderDays:
      REMINDER_CHOICES.find((days) => String(days) === reminders) ?? null,
  };
}

export const saveLocale = (store: KeyValueStore, locale: Locale) =>
  store.setItem(LOCALE_KEY, locale);

export const saveScheme = (store: KeyValueStore, scheme: SchemePref) =>
  store.setItem(SCHEME_KEY, scheme);

export const REMINDERS_KEY = 'hl-bill-reminders';
export const saveReminderDays = (store: KeyValueStore, days: number | null) =>
  store.setItem(REMINDERS_KEY, days === null ? '' : String(days));

export const RESTART_KEY = 'hl-dir-restart';

/** The direction a restart was last attempted for ('' = none). */
export async function loadRestart(
  store: KeyValueStore,
): Promise<'rtl' | 'ltr' | null> {
  const value = await store.getItem(RESTART_KEY);
  return value === 'rtl' || value === 'ltr' ? value : null;
}

export const saveRestart = (
  store: KeyValueStore,
  direction: 'rtl' | 'ltr' | null,
) => store.setItem(RESTART_KEY, direction ?? '');
