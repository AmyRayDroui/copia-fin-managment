import { ApolloProvider } from '@apollo/client/react';
import { dir, type Locale } from '@hl/i18n';
import { loadCatalogs } from '@hl/i18n/server';
import { render } from '@testing-library/react';
import { createTranslator, NextIntlClientProvider } from 'next-intl';
import { resolve } from 'node:path';
import type { ReactElement } from 'react';
import { type DemoBackend, createDemoBackend, createDemoLink } from '@hl/demo';
import { createApolloClient } from '../lib/apollo/client';
import {
  ExportContext,
  SessionContext,
  UploadContext,
} from '../components/session';
import { ToastProvider } from '../components/toaster';

const ROOT = resolve(__dirname, '../../../..');
export const catalogs = loadCatalogs(resolve(ROOT, 'packages/domains'), {
  common: resolve(ROOT, 'packages/kernel/i18n/locales'),
});

export interface RenderOptions {
  /** The in-memory API behind the demo link (shared with the test to publish events / inspect). */
  backend?: DemoBackend;
  /** Signed in: pages that skip their queries / subscriptions while signed out come alive. */
  signedIn?: boolean;
}

/**
 * Renders with the real en/he catalogs, the matching `dir`, an Apollo client on the fake demo
 * link, and (when signed in) the upload stub and toaster the app shell provides.
 */
export function renderApp(
  ui: ReactElement,
  locale: Locale = 'en',
  {
    backend = createDemoBackend({ stepMs: 5 }),
    signedIn = false,
  }: RenderOptions = {},
) {
  document.documentElement.lang = locale;
  document.documentElement.dir = dir(locale);
  const client = createApolloClient({
    getToken: async () => null,
    link: createDemoLink(0, backend),
  });
  const t = createTranslator({ locale, messages: catalogs[locale] });
  const tree = (
    <NextIntlClientProvider locale={locale} messages={catalogs[locale]}>
      <ApolloProvider client={client}>
        {signedIn ? (
          <SessionContext value={{ signedIn: true }}>
            <UploadContext value={backend.upload}>
              <ExportContext
                value={async ({ kind, filter }) =>
                  new Blob([
                    await backend.exportCsv(
                      kind,
                      (filter ?? {}) as object,
                      t as (key: string) => string,
                    ),
                  ])
                }
              >
                <ToastProvider>{ui}</ToastProvider>
              </ExportContext>
            </UploadContext>
          </SessionContext>
        ) : (
          ui
        )}
      </ApolloProvider>
    </NextIntlClientProvider>
  );
  return { ...render(tree), client, backend };
}
