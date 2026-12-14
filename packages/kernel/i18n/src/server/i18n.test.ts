import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dir } from '../shared/index.js';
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
