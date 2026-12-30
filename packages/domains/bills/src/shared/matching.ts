import { normalizeText } from '@hl/ledger';
import { daysBetween } from './schedule.js';

/** A payment may be this many days before or after the due date. */
export const MATCH_DAYS = 7;
/** How far an estimated amount may be off. A fixed one must be exact. */
export const ESTIMATE_TOLERANCE = 0.2;

export interface Payable {
  /** The occurrence. */
  id: string;
  dueDate: string;
  /** Rows someone said are not this payment. */
  rejected: readonly string[];
  bill: {
    accountId: string | null;
    /** Positive. */
    expectedAmount: number;
    isEstimate: boolean;
    matchPattern: string | null;
  };
}
/** A ledger row. */
export interface Payment {
  id: string;
  accountId: string;
  date: string;
  /** Signed: money out is negative. */
  amount: number;
  kind: string;
  description: string;
}

const cents = (n: number) => Math.round(n * 100);

/**
 * An estimate without a text to look for could be any purchase of about that size, so it is only
 * matched by hand.
 */
export const canMatchItself = (bill: Payable['bill']): boolean =>
  !bill.isEstimate || bill.matchPattern !== null;

export function paysBill(p: Payment, { bill, ...due }: Payable): boolean {
  const { matchPattern: pattern, expectedAmount } = bill;
  if (!canMatchItself(bill) || p.amount >= 0) return false;
  // A transfer is not spending, unless the bill names it (a card bill, say).
  if (p.kind !== 'regular' && !pattern) return false;
  if (bill.accountId && p.accountId !== bill.accountId) return false;
  if (Math.abs(daysBetween(due.dueDate, p.date)) > MATCH_DAYS) return false;
  if (due.rejected.includes(p.id)) return false;
  const off = Math.abs(cents(-p.amount) - cents(expectedAmount));
  const allowed = bill.isEstimate
    ? cents(expectedAmount) * ESTIMATE_TOLERANCE
    : 0;
  if (off > allowed) return false;
  return (
    !pattern ||
    normalizeText(p.description).includes(normalizeText(pattern).trim())
  );
}

/** Pairs each due bill with at most one row and each row with at most one bill, closest date first. */
export function matchPayments(
  due: readonly Payable[],
  payments: readonly Payment[],
): { occurrenceId: string; transactionId: string }[] {
  const pairs = due
    .flatMap((d) =>
      payments
        .filter((p) => paysBill(p, d))
        .map((p) => ({
          d,
          p,
          days: Math.abs(daysBetween(d.dueDate, p.date)),
          off: Math.abs(-p.amount - d.bill.expectedAmount),
        })),
    )
    .sort(
      (a, b) =>
        a.days - b.days ||
        a.off - b.off ||
        a.d.id.localeCompare(b.d.id) ||
        a.p.id.localeCompare(b.p.id),
    );
  const used = new Set<string>();
  return pairs.flatMap(({ d, p }) => {
    if (used.has(d.id) || used.has(p.id)) return [];
    used.add(d.id).add(p.id);
    return [{ occurrenceId: d.id, transactionId: p.id }];
  });
}
