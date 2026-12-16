import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { locales, type Locale } from '../shared/index.js';

export type Messages = { [key: string]: string | Messages };
/** locale -> namespace (domain name) -> messages */
export type Catalogs = Record<Locale, Record<string, Messages>>;

/**
 * Merges `<domainsDir>/<domain>/locales/<locale>.json` into namespaces named after the domain.
 * `extra` adds namespaces that are not domains: namespace -> a directory holding `<locale>.json`
 * (e.g. `{ common: '<repo>/packages/kernel/i18n/locales' }` for the shared UI strings).
 */
export function loadCatalogs(
  domainsDir: string,
  extra: Record<string, string> = {},
): Catalogs {
  const catalogs = Object.fromEntries(locales.map((l) => [l, {}])) as Catalogs;
  const sources = [
    ...readdirSync(domainsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => [d.name, join(domainsDir, d.name, 'locales')] as const),
    ...Object.entries(extra),
  ];
  for (const [namespace, dir] of sources) {
    for (const locale of locales) {
      try {
        catalogs[locale][namespace] = JSON.parse(
          readFileSync(join(dir, `${locale}.json`), 'utf8'),
        ) as Messages;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
    }
  }
  return catalogs;
}

function flatten(messages: Messages, prefix = ''): string[] {
  return Object.entries(messages).flatMap(([k, v]) =>
    typeof v === 'string' ? [prefix + k] : flatten(v, `${prefix}${k}.`),
  );
}

/** Keys present in `en` but absent from another locale, as `locale:namespace.key`. */
export function findMissingKeys(catalogs: Catalogs): string[] {
  const missing: string[] = [];
  for (const locale of locales) {
    if (locale === 'en') continue;
    for (const [ns, messages] of Object.entries(catalogs.en)) {
      const have = new Set(flatten(catalogs[locale][ns] ?? {}));
      for (const key of flatten(messages)) {
        if (!have.has(key)) missing.push(`${locale}:${ns}.${key}`);
      }
    }
  }
  return missing;
}
