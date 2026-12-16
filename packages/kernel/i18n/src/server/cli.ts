import { fileURLToPath } from 'node:url';
import { findMissingKeys, loadCatalogs } from './index.js';

// Shared UI strings (`common` namespace) live next to this package: dist/server -> ../../locales.
const commonDir = fileURLToPath(new URL('../../locales', import.meta.url));
const missing = findMissingKeys(
  loadCatalogs(process.argv[2] ?? 'packages/domains', { common: commonDir }),
);
if (missing.length > 0) {
  console.error(`i18n: missing keys:\n${missing.join('\n')}`);
  process.exit(1);
}
console.log('i18n: all locales have every key in en');
