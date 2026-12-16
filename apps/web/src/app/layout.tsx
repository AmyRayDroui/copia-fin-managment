import { heIL } from '@clerk/localizations';
import { ClerkProvider } from '@clerk/nextjs';
import { dir, type Locale } from '@hl/i18n';
import type { Metadata, Viewport } from 'next';
import { Heebo, Nunito } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { ClerkApolloProvider } from '../components/apollo-providers';
import { AppShell } from '../components/app-shell';
import { themeInitScript } from '../lib/theme';
import './globals.css';

// Self-hosted by next/font at build time. Nunito for Latin, Heebo for Hebrew (and as Latin fallback).
const nunito = Nunito({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-nunito',
  display: 'swap',
});
const heebo = Heebo({
  subsets: ['hebrew', 'latin'],
  variable: '--font-heebo',
  display: 'swap',
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('common.app.name') };
}

export const viewport: Viewport = { colorScheme: 'light dark' };

/** Dev-only demo mode (fake data, no Clerk). The literal condition is folded away in production builds. */
async function loadDemo() {
  if (
    process.env.NODE_ENV !== 'production' &&
    process.env.NEXT_PUBLIC_HL_DEMO === '1'
  ) {
    return (await import('../components/demo-providers')).DemoProviders;
  }
  return null;
}

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const locale = (await getLocale()) as Locale;
  const Demo = await loadDemo();
  return (
    <html
      lang={locale}
      dir={dir(locale)}
      data-scheme="light"
      className={`${nunito.variable} ${heebo.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="font-sans">
        <NextIntlClientProvider>
          {Demo ? (
            <Demo>
              <AppShell demo>{children}</AppShell>
            </Demo>
          ) : (
            <ClerkProvider localization={locale === 'he' ? heIL : undefined}>
              <ClerkApolloProvider>
                <AppShell demo={false}>{children}</AppShell>
              </ClerkApolloProvider>
            </ClerkProvider>
          )}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
