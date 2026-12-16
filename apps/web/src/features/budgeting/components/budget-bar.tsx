'use client';

import type { Locale } from '@hl/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { formatMoney } from '../../../lib/format';
import { useAfterPaint } from '../../../lib/use-after-paint';
import { budgetStatus } from '../lib/status';

/** Planned-vs-actual bar plus its "X left · Y budget" line, for one category row. */
export function BudgetBar({
  planned,
  actual,
  color,
}: {
  planned: number | null;
  actual: number;
  /** Palette index of the category's chart colour. */
  color: number;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const ready = useAfterPaint();
  const status = budgetStatus(planned, actual);
  const money = (v: number) => formatMoney(v, locale);
  const width = status.kind === 'none' || !ready ? 0 : status.progress * 100;
  return (
    <>
      <div className="mini" aria-hidden="true">
        <div
          style={{
            width: `${width}%`,
            background:
              status.kind === 'over' ? 'var(--exp)' : `var(--c${color})`,
          }}
        />
      </div>
      <div className={status.kind === 'over' ? 'st over' : 'st'}>
        {status.kind === 'none'
          ? t('budgeting.dashboard.none')
          : t(`budgeting.dashboard.${status.kind}`, {
              amount: money(status.amount),
              planned: money(status.planned),
            })}
      </div>
    </>
  );
}
