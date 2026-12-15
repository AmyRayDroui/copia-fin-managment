export type CategoryKind = 'income' | 'expense';

const MONTH = /^(?:19|20|21)\d{2}-(?:0[1-9]|1[0-2])$/;
export const isMonth = (s: string): boolean => MONTH.test(s);

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * First and last day of a `YYYY-MM` month, inclusive, as `YYYY-MM-DD` strings. Pure calendar
 * arithmetic on UTC (never the server's timezone), matching the DATE-typed `Transaction.date`.
 */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); // day 0 of next month
  return { from: `${month}-01`, to: `${month}-${pad(last)}` };
}

/** `month` moved by `delta` months (negative = earlier). */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const i = y * 12 + (m - 1) + delta;
  return `${Math.floor(i / 12)}-${pad((i % 12) + 1)}`;
}

/**
 * Sign convention (shared by budgets and insights). Ledger amounts are signed: negative = money
 * out, positive = money in. A category's ledger total is shown in the direction of its kind:
 *  - expense category: `-total`, so spending is positive and a refund (a positive amount in an
 *    expense category) REDUCES the figure (net spend, can go negative if refunds exceed spend);
 *  - income category: `total` as-is, so a reversal (negative amount) reduces income.
 */
export function inKindDirection(kind: CategoryKind, total: number): number {
  return kind === 'expense' ? (total === 0 ? 0 : -total) : total;
}
