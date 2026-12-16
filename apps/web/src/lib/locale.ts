import { defaultLocale, isLocale, type Locale } from '@hl/i18n';

export const LOCALE_COOKIE = 'hl-locale';
const ONE_YEAR = 60 * 60 * 24 * 365;

/** The best supported locale in an `Accept-Language` header (q-values honoured), if any. */
export function fromAcceptLanguage(
  header: string | null | undefined,
): Locale | undefined {
  const ranked = (header ?? '')
    .split(',')
    .map((part) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      return {
        primary: tag.trim().toLowerCase().split('-')[0] ?? '',
        q: q === undefined ? 1 : Number(q.slice(2)),
      };
    })
    .filter((c) => c.primary !== '' && c.q > 0)
    .sort((a, b) => b.q - a.q);
  return ranked.map((c) => c.primary).find(isLocale);
}

/** Cookie (the user's explicit choice) beats the browser language, which beats the default. */
export function resolveLocale(input: {
  cookie?: string | undefined;
  acceptLanguage?: string | null | undefined;
}): Locale {
  if (input.cookie !== undefined && isLocale(input.cookie)) return input.cookie;
  return fromAcceptLanguage(input.acceptLanguage) ?? defaultLocale;
}

/** `document.cookie` assignment that remembers the choice for a year. */
export const localeCookie = (locale: Locale) =>
  `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${ONE_YEAR}; SameSite=Lax`;
