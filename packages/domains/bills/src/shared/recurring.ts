import { normalizeText } from '@hl/ledger';
import { ESTIMATE_TOLERANCE } from './matching.js';
import { dayInMonth, daysBetween } from './schedule.js';

export const MIN_REPEATS = 3;
/** A charge may fall this many days off its schedule (weekends, holidays). */
export const DRIFT_DAYS = 5;
/** How far back charges are looked at: enough for three quarterly ones and to spare. */
export const LOOK_BACK_MONTHS = 13;
const INTERVALS = [1, 2, 3, 6];
const MIN_PATTERN = 3;

export interface Charge {
  id: string;
  accountId: string;
  date: string;
  /** Negative. */
  amount: number;
  description: string;
  categoryId: string | null;
}
export interface RecurringBill {
  /** The same charges always give the same key. */
  key: string;
  name: string;
  accountId: string;
  categoryId: string | null;
  /** Positive: the latest charge. */
  expectedAmount: number;
  isEstimate: boolean;
  everyMonths: number;
  dayOfMonth: number;
  /** The next due date. */
  startsOn: string;
  matchPattern: string;
  count: number;
  /** The charges it was seen in, oldest first. */
  chargeIds: string[];
}

/** Whether someone already added a bill for these charges. */
export const coversCharges = (
  bill: { accountId: string | null; matchPattern: string | null },
  found: RecurringBill,
): boolean =>
  bill.matchPattern !== null &&
  (!bill.accountId || bill.accountId === found.accountId) &&
  normalizeText(found.name).includes(normalizeText(bill.matchPattern));

/** Descriptions often carry a month or an invoice number: compare them without digits. */
const groupKey = (description: string) =>
  normalizeText(description)
    .replace(/[\d/.#*-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function commonStart(texts: readonly string[]): string {
  let start = texts[0] ?? '';
  for (const t of texts)
    while (!t.startsWith(start)) start = start.slice(0, -1);
  return start.replace(/[\d\s/.#*-]+$/, ''); // not half of a date or number
}

/** The day of the month the charges aim at: 30 April after 31 March means the 31st. */
function targetDay(dates: readonly string[]): number {
  const days = dates.map((d) => Number(d.slice(8)));
  const latest = Math.max(...days);
  return dates.every((d) => dayInMonth(d, 0, latest) === d)
    ? latest
    : days.at(-1)!;
}

/** Charges of about the same amount at a regular interval of months, still going on `today`. */
export function findRecurring(
  charges: readonly Charge[],
  today: string,
): RecurringBill[] {
  const groups = new Map<string, Charge[]>();
  for (const c of charges) {
    const text = groupKey(c.description);
    if (text.length < MIN_PATTERN) continue;
    const key = `${c.accountId}:${text}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  return [...groups].flatMap(([key, unsorted]) => {
    if (unsorted.length < MIN_REPEATS) return [];
    const group = unsorted.sort((a, b) => a.date.localeCompare(b.date));
    const last = group.at(-1)!;
    const lastAmount = -last.amount;
    const similar = group.every(
      (c) =>
        Math.abs(-c.amount - lastAmount) <= lastAmount * ESTIMATE_TOLERANCE,
    );
    if (!similar) return [];

    const onTime = (from: string, to: string, months: number) =>
      Math.abs(
        daysBetween(dayInMonth(from, months, Number(from.slice(8))), to),
      ) <= DRIFT_DAYS;
    const everyMonths = INTERVALS.find((n) =>
      group.every((c, i) => i === 0 || onTime(group[i - 1]!.date, c.date, n)),
    );
    if (!everyMonths) return [];

    const dayOfMonth = targetDay(group.map((c) => c.date));
    const startsOn = dayInMonth(last.date, everyMonths, dayOfMonth);
    // Long past its next date: it has stopped.
    if (daysBetween(startsOn, today) > 2 * DRIFT_DAYS) return [];

    const matchPattern = commonStart(
      group.map((c) => normalizeText(c.description).trim()),
    );
    if (matchPattern.length < MIN_PATTERN) return [];
    return [
      {
        key: `${key}:${everyMonths}`,
        name: last.description.trim(),
        accountId: last.accountId,
        categoryId: last.categoryId,
        expectedAmount: lastAmount,
        isEstimate: group.some((c) => c.amount !== last.amount),
        everyMonths,
        dayOfMonth,
        startsOn,
        matchPattern,
        count: group.length,
        chargeIds: group.map((c) => c.id),
      },
    ];
  });
}
