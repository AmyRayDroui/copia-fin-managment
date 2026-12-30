import { findMissingKeys, loadCatalogs } from '@hl/i18n/server';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { catalogs } from './catalogs';
import { createI18n, translator } from './create';

const ROOT = resolve(__dirname, '../../../../..');
type Messages = { [key: string]: string | Messages };

const has = (messages: Messages, path: string): boolean => {
  let node: string | Messages | undefined = messages;
  for (const part of path.split('.')) {
    if (typeof node !== 'object') return false;
    node = node[part];
  }
  return typeof node === 'string';
};

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return ['.ts', '.tsx'].includes(extname(e.name)) &&
      !e.name.includes('.test.')
      ? [path]
      : [];
  });
}

describe('the bundled catalogs are the ones the web app reads', () => {
  const loaded = loadCatalogs(join(ROOT, 'packages/domains'), {
    common: join(ROOT, 'packages/kernel/i18n/locales'),
    mobile: join(ROOT, 'apps/mobile/locales'),
  });

  it('has every domain (a new domain must be added to catalogs.ts), common and mobile', () => {
    expect(Object.keys(catalogs.en).sort()).toEqual(
      Object.keys(loaded.en).sort(),
    );
    expect(Object.keys(catalogs.he).sort()).toEqual(
      Object.keys(loaded.he).sort(),
    );
  });

  it('has the same messages as loadCatalogs', () => {
    expect(catalogs).toEqual(loaded);
  });

  it('every locale has every key of en, mobile-only strings included', () => {
    expect(findMissingKeys(catalogs)).toEqual([]);
  });
});

describe('message keys used by the app exist in en and he', () => {
  const used = sources(resolve(__dirname, '../../..'))
    .flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/\bt\(\s*'([\w.]+)'/g)].map(
        (m) => m[1]!,
      ),
    )
    .filter((key) => key.includes('.'));

  it('finds the keys it is meant to check', () => {
    expect(used.length).toBeGreaterThan(30);
  });

  it.each([...new Set(used)])('%s', (key) => {
    const [namespace, ...rest] = key.split('.');
    for (const locale of ['en', 'he'] as const) {
      expect(
        has(catalogs[locale][namespace!] ?? {}, rest.join('.')),
        `${locale}:${key}`,
      ).toBe(true);
    }
  });

  it('dynamic keys resolve in both locales', () => {
    const keys = [
      ...['income', 'expense', 'net'].map((k) => `insights.dashboard.${k}`),
      ...['left', 'over'].map((k) => `budgeting.dashboard.${k}`),
      ...['light', 'dark', 'system'].map((k) => `common.theme.${k}`),
      ...['dashboard', 'transactions', 'settings'].map(
        (k) => `common.nav.${k}`,
      ),
      ...['mine', 'shared'].map((k) => `identity.household.names.${k}`),
    ];
    for (const key of keys) {
      const [ns, ...rest] = key.split('.');
      for (const locale of ['en', 'he'] as const)
        expect(has(catalogs[locale][ns!] ?? {}, rest.join('.')), key).toBe(
          true,
        );
    }
  });
});

describe('i18next + ICU over the catalogs', () => {
  it('formats plurals and values like next-intl does on the web', () => {
    const en = translator(createI18n('en'));
    expect(en('ledger.transactions.loaded', { count: 1 })).toBe(
      '1 transaction loaded',
    );
    expect(en('ledger.transactions.loaded', { count: 5 })).toBe(
      '5 transactions loaded',
    );
    expect(
      en('budgeting.dashboard.left', { amount: '₪100', planned: '₪500' }),
    ).toBe('₪100 left · ₪500 budget');
  });

  it('still formats plurals when the engine has no Intl.PluralRules (Hermes)', () => {
    const intl = Intl as { PluralRules?: unknown };
    const real = intl.PluralRules;
    delete intl.PluralRules;
    try {
      const t = translator(createI18n('he'));
      expect(t('ledger.transactions.loaded', { count: 1 })).toBe(
        'נטענה תנועה 1',
      );
      expect(t('ledger.transactions.loaded', { count: 3 })).toBe(
        'נטענו 3 תנועות',
      );
    } finally {
      intl.PluralRules = real;
    }
  });

  it('switches language in place and knows which keys exist', () => {
    const i18n = createI18n('en');
    const t = translator(i18n);
    expect(t('common.nav.settings')).toBe('Settings');
    void i18n.changeLanguage('he');
    expect(t('common.nav.settings')).toBe('הגדרות');
    expect(t('ledger.transactions.loaded', { count: 1 })).toBe('נטענה תנועה 1');
    expect(t.has('common.nav.settings')).toBe(true);
    expect(t.has('nope.nothing')).toBe(false);
  });
});
