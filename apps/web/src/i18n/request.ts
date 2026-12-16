import { loadCatalogs, type Catalogs } from '@hl/i18n/server';
import { cookies, headers } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import { resolve } from 'node:path';
import { LOCALE_COOKIE, resolveLocale } from '../lib/locale';

// Next runs from apps/web; the catalogs live in the packages (SPEC §11).
const ROOT = resolve(process.cwd(), '../..');
let catalogs: Catalogs | undefined;
const load = () =>
  (catalogs ??= loadCatalogs(resolve(ROOT, 'packages/domains'), {
    common: resolve(ROOT, 'packages/kernel/i18n/locales'),
  }));

export default getRequestConfig(async () => {
  const locale = resolveLocale({
    cookie: (await cookies()).get(LOCALE_COOKIE)?.value,
    acceptLanguage: (await headers()).get('accept-language'),
  });
  return { locale, messages: load()[locale] };
});
