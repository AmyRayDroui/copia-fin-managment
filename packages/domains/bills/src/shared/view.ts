import { dayInMonth, daysBetween, shiftDays } from './schedule.js';

/** Occurrences exist this far ahead, and are made up to this far back. */
export const WINDOW_DAYS = 60;
/** What the app offers; the API takes any whole number up to 60. */
export const billIntervals = [1, 2, 3, 6, 12] as const;

/** The one range every screen asks for, so they share a cached answer. */
export const billsRange = (today: string) => ({
  from: shiftDays(today, -WINDOW_DAYS),
  to: shiftDays(today, WINDOW_DAYS),
});

interface Listed {
  dueDate: string;
  status: string;
}

/** What the screens show, for occurrences ordered oldest first. */
export function groupOccurrences<T extends Listed>(
  rows: readonly T[],
  today: string,
): { overdue: T[]; upcoming: T[]; settled: T[] } {
  const due = rows.filter((r) => r.status === 'due');
  return {
    overdue: due.filter((r) => r.dueDate < today),
    upcoming: due.filter((r) => r.dueDate >= today),
    /** Newest first. */
    settled: rows.filter((r) => r.status !== 'due').reverse(),
  };
}

/** Message key and count for "in 3 days". */
export function whenDue(
  dueDate: string,
  today: string,
): { key: string; count: number } {
  const days = daysBetween(today, dueDate);
  const key =
    days < 0 ? 'ago' : days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'in';
  return { key: `bills.when.${key}`, count: Math.abs(days) };
}

/** Message key for "every 3 months" (`other` takes the count). */
export const everyKey = (everyMonths: number): string =>
  (billIntervals as readonly number[]).includes(everyMonths)
    ? `bills.every.m${everyMonths}`
    : 'bills.every.other';

/** Whether "always on the last day" is a question: a 31st already says it. */
export const isShortMonthEnd = (day: string): boolean =>
  !day.endsWith('-31') && dayInMonth(day, 0, 31) === day;
