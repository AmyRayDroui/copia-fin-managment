'use client';

import { useTranslations } from 'next-intl';
import { cn } from '../../../lib/cn';
import { AnimatedMoney } from './animated-money';

export function KpiTiles({
  income,
  expense,
  net,
  notes,
}: {
  income: number;
  expense: number;
  net: number;
  /** A line under each amount, such as last year's. */
  notes?: Record<'income' | 'expense' | 'net', string> | undefined;
}) {
  const t = useTranslations();
  const tiles = [
    ['k-inc', 'income', income],
    ['k-exp', 'expense', expense],
    ['k-net', 'net', net],
  ] as const;
  return (
    <div className={cn('kpis', notes && 'kpis-wide')}>
      {tiles.map(([cls, key, value]) => (
        <div key={key} className={`kpi ${cls}`}>
          <span>{t(`insights.dashboard.${key}`)}</span>
          <b className="num" data-testid={`kpi-${key}`}>
            <AnimatedMoney value={value} />
          </b>
          {notes ? <span>{notes[key]}</span> : null}
        </div>
      ))}
    </div>
  );
}
