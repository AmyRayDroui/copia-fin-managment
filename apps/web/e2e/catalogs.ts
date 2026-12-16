import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Locale = 'en' | 'he';
export const LOCALES: Locale[] = ['en', 'he'];

type Messages = { [key: string]: string | Messages };

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const domains = join(root, 'packages/domains');

function load(locale: Locale): Messages {
  const read = (dir: string) =>
    JSON.parse(
      readFileSync(join(dir, 'locales', `${locale}.json`), 'utf8'),
    ) as Messages;
  const out: Messages = { common: read(join(root, 'packages/kernel/i18n')) };
  for (const d of readdirSync(domains, { withFileTypes: true }))
    if (d.isDirectory()) out[d.name] = read(join(domains, d.name));
  return out;
}
const catalogs = { en: load('en'), he: load('he') };

/** A string from the real catalogs (so the tests follow copy changes), with `{name}` filled in. */
export function tr(
  locale: Locale,
  key: string,
  values: Record<string, string | number> = {},
): string {
  let node: string | Messages | undefined = catalogs[locale];
  for (const part of key.split('.')) {
    if (typeof node !== 'object') break;
    node = node[part];
  }
  if (typeof node !== 'string')
    throw new Error(`Missing ${locale} message: ${key}`);
  return node.replace(/\{(\w+)\}/g, (_, k: string) =>
    String(values[k] ?? `{${k}}`),
  );
}
