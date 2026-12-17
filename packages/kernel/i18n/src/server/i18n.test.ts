import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  defaultLocale,
  dir,
  formatDate,
  formatNumber,
  isLocale,
  locales,
} from '../shared/index.js';
import { findMissingKeys, loadCatalogs } from './index.js';

function fixture(he: object) {
  const root = mkdtempSync(join(tmpdir(), 'i18n-'));
  mkdirSync(join(root, 'accounts', 'locales'), { recursive: true });
  const write = (l: string, d: object) =>
    writeFileSync(
      join(root, 'accounts', 'locales', `${l}.json`),
      JSON.stringify(d),
    );
  write('en', { title: 'Accounts', nested: { add: 'Add' } });
  write('he', he);
  return root;
}

describe('i18n', () => {
  it('dir is rtl for he only', () => {
    expect([dir('he'), dir('en')]).toEqual(['rtl', 'ltr']);
  });

  it('merges domain catalogs by namespace and passes when complete', () => {
    const catalogs = loadCatalogs(
      fixture({ title: 'חשבונות', nested: { add: 'הוסף' } }),
    );
    expect(catalogs.he.accounts).toEqual({
      title: 'חשבונות',
      nested: { add: 'הוסף' },
    });
    expect(findMissingKeys(catalogs)).toEqual([]);
  });

  it('fails when a he key is missing', () => {
    const missing = findMissingKeys(
      loadCatalogs(fixture({ title: 'חשבונות' })),
    );
    expect(missing).toEqual(['he:accounts.nested.add']);
  });
});

function tmp() {
  return mkdtempSync(join(tmpdir(), 'i18n-'));
}
function put(root: string, domain: string, locale: string, content: string) {
  mkdirSync(join(root, domain, 'locales'), { recursive: true });
  writeFileSync(join(root, domain, 'locales', `${locale}.json`), content);
}

describe('shared', () => {
  it('exposes en and he with en as default', () => {
    expect(locales).toEqual(['en', 'he']);
    expect(defaultLocale).toBe('en');
  });

  it('isLocale accepts only supported locales, exactly', () => {
    expect(isLocale('en')).toBe(true);
    expect(isLocale('he')).toBe(true);
    for (const bad of ['', 'EN', 'en-US', 'fr', ' he', 'constructor']) {
      expect(isLocale(bad)).toBe(false);
    }
  });

  it('formats numbers and dates per locale', () => {
    expect(formatNumber(1234.5, 'en')).toBe('1,234.5');
    expect(formatNumber(0.256, 'en', { style: 'percent' })).toBe('26%');
    expect(formatNumber(1234.5, 'he')).toBe('1,234.5');
    const d = new Date(Date.UTC(2026, 0, 31, 12));
    const opts = { timeZone: 'UTC', dateStyle: 'short' } as const;
    expect(formatDate(d, 'en', opts)).toBe('1/31/26');
    expect(formatDate(d.getTime(), 'he', opts)).toBe('31.1.2026');
  });
});

describe('loadCatalogs', () => {
  it('returns empty catalogs for an empty directory', () => {
    expect(loadCatalogs(tmp())).toEqual({ en: {}, he: {} });
  });

  it('skips non-directory entries and domains without locale files', () => {
    const root = tmp();
    writeFileSync(join(root, 'README.md'), 'x');
    mkdirSync(join(root, 'empty'));
    put(root, 'a', 'en', '{"k":"v"}');
    const c = loadCatalogs(root);
    expect(c.en).toEqual({ a: { k: 'v' } });
    expect(c.he).toEqual({});
  });

  it('throws on invalid JSON rather than hiding it', () => {
    const root = tmp();
    put(root, 'a', 'en', '{nope');
    expect(() => loadCatalogs(root)).toThrow(SyntaxError);
  });

  it('rethrows non-ENOENT fs errors', () => {
    const root = tmp();
    writeFileSync(join(root, 'a'), 'x'); // a file, so it is skipped
    mkdirSync(join(root, 'b'));
    writeFileSync(join(root, 'b', 'locales'), 'a file, not a dir'); // ENOTDIR
    expect(() => loadCatalogs(root)).toThrow(/ENOTDIR/);
  });
});

describe('findMissingKeys', () => {
  const cat = (en: object, he: object) =>
    ({ en: { ns: en }, he: { ns: he } }) as never;

  it('is empty when identical', () => {
    expect(findMissingKeys(cat({ a: 'x' }, { a: 'y' }))).toEqual([]);
  });

  it('ignores extra keys in he', () => {
    expect(findMissingKeys(cat({ a: 'x' }, { a: 'y', extra: 'z' }))).toEqual(
      [],
    );
  });

  it('reports deeply nested missing keys with dotted paths', () => {
    expect(
      findMissingKeys(
        cat({ a: { b: { c: 'x', d: 'y' } } }, { a: { b: { c: 'x' } } }),
      ),
    ).toEqual(['he:ns.a.b.d']);
  });

  it('reports a whole subtree when he has a string where en has an object', () => {
    expect(findMissingKeys(cat({ a: { b: 'x' } }, { a: 'flat' }))).toEqual([
      'he:ns.a.b',
    ]);
  });

  it('reports every key when the namespace is absent in he', () => {
    const catalogs = { en: { ns: { a: 'x', b: { c: 'y' } } }, he: {} } as never;
    expect(findMissingKeys(catalogs)).toEqual(['he:ns.a', 'he:ns.b.c']);
  });

  it('does not require he-only namespaces to exist in en', () => {
    const catalogs = { en: {}, he: { only: { a: 'x' } } } as never;
    expect(findMissingKeys(catalogs)).toEqual([]);
  });
});

describe('cli', () => {
  const argv = process.argv;
  afterEach(() => {
    process.argv = argv;
    vi.restoreAllMocks();
    vi.resetModules();
  });

  async function run(root: string, ...more: string[]) {
    process.argv = [argv[0]!, 'cli', root, ...more];
    const exit = vi
      .spyOn(process, 'exit')
      .mockImplementation((() => {}) as never);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await import('./cli.js');
    return { exit, err, log };
  }

  it('prints success and does not exit when complete', async () => {
    const root = tmp();
    put(root, 'a', 'en', '{"k":"v"}');
    put(root, 'a', 'he', '{"k":"ו"}');
    const { exit, log } = await run(root);
    expect(exit).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('all locales'));
  });

  it('lists missing keys and exits 1', async () => {
    const root = tmp();
    put(root, 'a', 'en', '{"k":"v"}');
    put(root, 'a', 'he', '{}');
    const { exit, err } = await run(root);
    expect(exit).toHaveBeenCalledWith(1);
    expect(err).toHaveBeenCalledWith(expect.stringContaining('he:a.k'));
  });
});

describe('cli extra namespaces', () => {
  it('checks `<namespace>=<dir>` catalogs for parity too', async () => {
    const root = tmp();
    put(root, 'a', 'en', '{"k":"v"}');
    put(root, 'a', 'he', '{"k":"ו"}');
    const extra = mkdtempSync(join(tmpdir(), 'i18n-extra-'));
    writeFileSync(join(extra, 'en.json'), '{"only":"en"}');
    writeFileSync(join(extra, 'he.json'), '{}');
    const argv = process.argv;
    process.argv = [argv[0]!, 'cli', root, `mobile=${extra}`];
    const exit = vi
      .spyOn(process, 'exit')
      .mockImplementation((() => {}) as never);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.resetModules();
    await import('./cli.js');
    expect(exit).toHaveBeenCalledWith(1);
    expect(err).toHaveBeenCalledWith(expect.stringContaining('he:mobile.only'));
    process.argv = argv;
    vi.restoreAllMocks();
    vi.resetModules();
  });
});

describe('extra (non-domain) namespaces', () => {
  it('loads them next to the domains and checks them for parity too', () => {
    const extra = mkdtempSync(join(tmpdir(), 'i18n-common-'));
    writeFileSync(join(extra, 'en.json'), JSON.stringify({ ok: 'OK' }));
    writeFileSync(join(extra, 'he.json'), JSON.stringify({}));
    const catalogs = loadCatalogs(
      fixture({ title: 'חשבונות', nested: { add: 'הוסף' } }),
      { common: extra },
    );
    expect(catalogs.en.common).toEqual({ ok: 'OK' });
    expect(findMissingKeys(catalogs)).toEqual(['he:common.ok']);
  });
});
