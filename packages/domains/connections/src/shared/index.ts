export * from './contract.js';
export * from './bills.js';

/** Published (with `{ householdId }`) when an app was connected: it has to hear about the bills. */
export const CONNECTIONS_CHANGED = 'connections.changed';
export const CONNECTIONS_QUEUE = 'connections.bills';

/** Easy to read out and type: no letters that look like digits, and case and dashes do not matter. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CODE_LENGTH = 12;
export const formatCode = (random: readonly number[]): string =>
  random
    .map((n) => ALPHABET[n % ALPHABET.length])
    .join('')
    .replace(/(.{4})(?=.)/g, '$1-');
export const normalizeCode = (code: string): string =>
  code.toUpperCase().replace(/[^0-9A-Z]/g, '');
