/** Routing key published (with `{ householdId }`) when a household's summaries may have changed. */
export const SUMMARY_CHANGED = 'insights.summary.changed';
/** Work queue that turns `ledger.transactions.changed` into `insights.summary.changed`. */
export const SUMMARY_QUEUE = 'insights.summary';
