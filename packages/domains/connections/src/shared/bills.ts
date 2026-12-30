import { shiftDays } from '@hl/bills';
import type { BillDue } from './contract.js';

/** The other app hears about bills this far ahead; what is older has stopped mattering there. */
export const AHEAD_DAYS = 60;
export const BACK_DAYS = 31;

interface Occurrence {
  id: string;
  dueDate: string;
  status: 'due' | 'paid' | 'skipped';
  bill: { name: string; expectedAmount: number };
}

const same = (a: BillDue, b: BillDue) =>
  a.name === b.name &&
  a.dueDate === b.dueDate &&
  a.status === b.status &&
  a.expected?.amount === b.expected?.amount &&
  a.expected?.currency === b.expected?.currency;

/**
 * What the other app does not know yet: compares the bills as they are with the last thing it was
 * told about each. Nothing gets lost this way, whatever happened in between, and an app that was
 * just connected hears about everything that is due.
 */
export function billNews(
  occurrences: readonly Occurrence[],
  told: readonly BillDue[],
  today: string,
  currency: string | undefined,
): BillDue[] {
  const last = new Map(told.map((t) => [t.billRef, t]));
  const news: BillDue[] = [];
  for (const { id, dueDate, status, bill } of occurrences) {
    const before = last.get(id);
    last.delete(id);
    if (!before && status !== 'due') continue; // it never heard of it
    const now: BillDue = {
      billRef: id,
      name: bill.name,
      dueDate,
      status: status === 'skipped' ? 'cancelled' : status,
      ...(currency && {
        expected: { amount: bill.expectedAmount.toFixed(2), currency },
      }),
    };
    if (!before || !same(before, now)) news.push(now);
  }
  // Told as due, but gone: the bill was deleted or has another schedule now.
  for (const t of last.values())
    if (t.status === 'due' && t.dueDate >= shiftDays(today, -BACK_DAYS))
      news.push({ ...t, status: 'cancelled' });
  return news;
}
