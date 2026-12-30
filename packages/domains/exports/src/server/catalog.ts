import type { Locale } from '@hl/i18n';
import { createRequire } from 'node:module';
import type { Translate } from '../shared/index.js';

const require = createRequire(import.meta.url);
type Messages = { [key: string]: string | Messages };

/** `exports.columns.date` in this language. Only the plain texts a file needs: no parameters. */
export function translator(locale: Locale): Translate {
  return (key) => {
    const [domain, ...path] = key.split('.');
    // Node keeps a required file, so this reads each one once.
    const messages = require(
      `@hl/${domain}/locales/${locale}.json`,
    ) as Messages;
    const text = path.reduce<string | Messages | undefined>(
      (m, k) => (typeof m === 'object' ? m[k] : undefined),
      messages,
    );
    return typeof text === 'string' ? text : key;
  };
}
