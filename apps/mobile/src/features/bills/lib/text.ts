import { everyKey, whenDue } from '@hl/bills';
import type { Locale } from '@hl/i18n';
import { formatAmount, formatDay } from '../../../lib/format';

type T = (key: string, values?: Record<string, string | number>) => string;

/** How a bill's amount, interval and due date are written. */
export const billText = (t: T, locale: Locale, today: string) => ({
  amount: (b: { expectedAmount: number; isEstimate: boolean }) => {
    const amount = formatAmount(b.expectedAmount, locale);
    return b.isEstimate ? t('bills.about', { amount }) : amount;
  },
  every: (months: number) => t(everyKey(months), { count: months }),
  day: (day: string) => formatDay(day, locale),
  /** "10 May 2026 · In 3 days" */
  due: (o: { dueDate: string; status: string }) => {
    const day = formatDay(o.dueDate, locale);
    if (o.status !== 'due') return day;
    const { key, count } = whenDue(o.dueDate, today);
    return `${day} · ${t(key, { count })}`;
  },
});
