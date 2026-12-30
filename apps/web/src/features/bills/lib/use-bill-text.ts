import { everyKey, whenDue } from '@hl/bills';
import type { OccurrenceRowFragment } from '@hl/bills/client';
import type { Locale } from '@hl/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { formatAmount, formatDay } from '../../../lib/format';

/** How a bill's amount, interval and due date are written. */
export function useBillText(today: string) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  return {
    amount: (b: { expectedAmount: number; isEstimate: boolean }) => {
      const amount = formatAmount(b.expectedAmount, locale);
      return b.isEstimate ? t('bills.about', { amount }) : amount;
    },
    every: (months: number) => t(everyKey(months), { count: months }),
    day: (day: string) => formatDay(day, locale),
    /** "10 May 2026 · In 3 days" */
    due: (o: Pick<OccurrenceRowFragment, 'dueDate' | 'status'>) => {
      const day = formatDay(o.dueDate, locale);
      if (o.status !== 'due') return day;
      const { key, count } = whenDue(o.dueDate, today);
      return `${day} · ${t(key, { count })}`;
    },
  };
}
