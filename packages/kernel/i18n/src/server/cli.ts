import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findMissingKeys, loadCatalogs } from './index.js';

// Shared UI strings (`common` namespace) live next to this package: dist/server -> ../../locales.
const commonDir = fileURLToPath(new URL('../../locales', import.meta.url));
// Further arguments add catalogs that are not domains: `<namespace>=<dir holding en.json, he.json>`
// (the mobile app's own strings, e.g. `mobile=apps/mobile/locales`).
const extra = Object.fromEntries(
  process.argv.slice(3).map((arg) => {
    const [namespace = '', dir = ''] = arg.split('=');
    return [namespace, resolve(dir)];
  }),
);
const missing = findMissingKeys(
  loadCatalogs(process.argv[2] ?? 'packages/domains', {
    common: commonDir,
    ...extra,
  }),
);
if (missing.length > 0) {
  console.error(`i18n: missing keys:\n${missing.join('\n')}`);
  process.exit(1);
}
console.log('i18n: all locales have every key in en');
