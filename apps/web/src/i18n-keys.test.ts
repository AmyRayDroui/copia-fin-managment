import { findMissingKeys } from '@hl/i18n/server';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { catalogs } from './testing/render';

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

describe('i18n catalogs used by the web app', () => {
  it('every locale has every key of en (all namespaces, including common)', () => {
    expect(findMissingKeys(catalogs)).toEqual([]);
  });

  // Static keys: t('insights.dashboard.title'). Dynamic ones (template strings) are checked below.
  const used = sources(join(import.meta.dirname))
    .flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/\bt\(\s*'([\w.]+)'/g)].map(
        (m) => m[1]!,
      ),
    )
    .filter((key) => key.includes('.'));

  it('finds the keys it is meant to check', () => {
    expect(used.length).toBeGreaterThan(15);
  });

  it.each([...new Set(used)])('%s exists in en and he', (key) => {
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
    ];
    for (const key of keys) {
      const [ns, ...rest] = key.split('.');
      for (const locale of ['en', 'he'] as const) {
        expect(
          has(catalogs[locale][ns!] ?? {}, rest.join('.')),
          `${locale}:${key}`,
        ).toBe(true);
      }
    }
    for (const locale of ['en', 'he'] as const) {
      const ledger = catalogs[locale]['ledger'] as { categories: Messages };
      expect(has(ledger.categories, 'uncategorized')).toBe(true);
    }
  });
});
