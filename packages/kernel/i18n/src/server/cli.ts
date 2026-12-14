import { findMissingKeys, loadCatalogs } from './index.js';

const missing = findMissingKeys(
  loadCatalogs(process.argv[2] ?? 'packages/domains'),
);
if (missing.length > 0) {
  console.error(`i18n: missing keys:\n${missing.join('\n')}`);
  process.exit(1);
}
console.log('i18n: all locales have every key in en');
