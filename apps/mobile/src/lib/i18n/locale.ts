import { defaultLocale, dir, isLocale, type Locale } from '@hl/i18n';

/** The user's explicit choice beats the device's language list, which beats the default. */
export function resolveLocale(
  stored: string | null | undefined,
  deviceLanguages: readonly string[],
): Locale {
  if (stored && isLocale(stored)) return stored;
  const device = deviceLanguages
    .map((tag) => tag.toLowerCase().split(/[-_]/)[0] ?? '')
    .find(isLocale);
  return device ?? defaultLocale;
}

/**
 * React Native lays out RTL through `I18nManager`, which only takes effect after a restart. The
 * direction to force, or `null` when the layout direction already matches the language.
 */
export function directionChange(
  locale: Locale,
  isRTL: boolean,
): 'rtl' | 'ltr' | null {
  const wanted = dir(locale);
  return wanted === (isRTL ? 'rtl' : 'ltr') ? null : wanted;
}

/**
 * Hermes' `Intl` may lack `PluralRules` (i18next-icu needs it for `{n, plural, ...}`). The catalogs
 * only use `one`/`other`; this is CLDR's rule for `en` and `he` (Hebrew also has `two`, unused by the catalogs).
 */
export function ensurePluralRules(intl: { PluralRules?: unknown }): boolean {
  if (typeof intl.PluralRules === 'function') return false;
  class FallbackPluralRules {
    constructor(private readonly locale: string | string[] = 'en') {}
    select(n: number): 'one' | 'two' | 'other' {
      const lang = String(
        Array.isArray(this.locale) ? this.locale[0] : this.locale,
      ).slice(0, 2);
      if (lang === 'he') {
        return n === 1 ? 'one' : n === 2 ? 'two' : 'other';
      }
      return n === 1 ? 'one' : 'other';
    }
    resolvedOptions() {
      return { locale: String(this.locale) };
    }
    static supportedLocalesOf(locales: string | string[]) {
      return ([] as string[]).concat(locales);
    }
  }
  intl.PluralRules = FallbackPluralRules;
  return true;
}
