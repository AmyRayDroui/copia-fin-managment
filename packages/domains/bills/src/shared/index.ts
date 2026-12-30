export * from './schedule.js';
export * from './matching.js';
export * from './recurring.js';
export * from './view.js';
export * from './form.js';

export const MAX_BILL_NAME = 100;
export const MAX_BILL_PATTERN = 200;
export const MAX_EVERY_MONTHS = 60;

export const occurrenceStatuses = ['due', 'paid', 'skipped'] as const;
export type OccurrenceStatus = (typeof occurrenceStatuses)[number];

/** Published after bills or their payments change (payload: `{ householdId }`). */
export const BILLS_CHANGED = 'bills.changed';
/** Worker queue: ledger changes that may pay a bill. */
export const BILLS_QUEUE = 'bills.match';
