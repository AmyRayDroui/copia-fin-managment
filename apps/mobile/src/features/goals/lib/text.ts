import type { GoalRowFragment } from '@hl/goals/client';
import type { Locale } from '@hl/i18n';
import { formatDay, formatMoney } from '../../../lib/format';

type Translate = (
  key: string,
  values?: Record<string, string | number>,
) => string;

/** Where a goal stands: reached, not known, or by when and how much a month that takes. */
export function goalText(
  t: Translate,
  locale: Locale,
  g: Pick<
    GoalRowFragment,
    'saved' | 'target' | 'targetDate' | 'neededPerMonth'
  >,
): string {
  if (g.saved === null || g.saved === undefined) return t('goals.unknown');
  if (g.saved >= g.target) return t('goals.met');
  return [
    g.targetDate && t('goals.by', { date: formatDay(g.targetDate, locale) }),
    g.neededPerMonth &&
      t('goals.needed', { amount: formatMoney(g.neededPerMonth, locale) }),
  ]
    .filter(Boolean)
    .join(' · ');
}
