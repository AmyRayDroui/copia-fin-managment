import { ApolloProvider } from '@apollo/client/react';
import { dir, type Locale } from '@hl/i18n';
import { loadCatalogs } from '@hl/i18n/server';
import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { resolve } from 'node:path';
import type { ReactElement } from 'react';
import { createApolloClient } from '../lib/apollo/client';
import { createDemoLink } from '../lib/demo/link';

const ROOT = resolve(__dirname, '../../../..');
export const catalogs = loadCatalogs(resolve(ROOT, 'packages/domains'), {
  common: resolve(ROOT, 'packages/kernel/i18n/locales'),
});

/** Renders with the real en/he catalogs, the matching `dir`, and an Apollo client on the fake demo link. */
export function renderApp(ui: ReactElement, locale: Locale = 'en') {
  document.documentElement.lang = locale;
  document.documentElement.dir = dir(locale);
  const client = createApolloClient({
    getToken: async () => null,
    link: createDemoLink(0),
  });
  return render(
    <NextIntlClientProvider locale={locale} messages={catalogs[locale]}>
      <ApolloProvider client={client}>{ui}</ApolloProvider>
    </NextIntlClientProvider>,
  );
}
