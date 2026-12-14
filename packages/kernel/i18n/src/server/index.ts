import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { locales, type Locale } from '../shared/index.js';

export type Messages = { [key: string]: string | Messages };
/** locale -> namespace (domain name) -> messages */
export type Catalogs = Record<Locale, Record<string, Messages>>;

/** Merges `<domainsDir>/<domain>/locales/<locale>.json` into namespaces named after the domain. */
export function loadCatalogs(domainsDir: string): Catalogs {
  const catalogs = Object.fromEntries(locales.map((l) => [l, {}])) as Catalogs;
  for (const domain of readdirSync(domainsDir, { withFileTypes: true })) {
    if (!domain.isDirectory()) continue;
    for (const locale of locales) {
      try {
        const file = join(domainsDir, domain.name, 'locales', `${locale}.json`);
        catalogs[locale][domain.name] = JSON.parse(
          readFileSync(file, 'utf8'),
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
