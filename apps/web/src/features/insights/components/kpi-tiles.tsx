'use client';

import { useTranslations } from 'next-intl';
import { AnimatedMoney } from './animated-money';

export function KpiTiles({
  income,
  expense,
  net,
}: {
  income: number;
  expense: number;
  net: number;
}) {
  const t = useTranslations();
  const tiles = [
    ['k-inc', 'income', income],
    ['k-exp', 'expense', expense],
    ['k-net', 'net', net],
  ] as const;
  return (
    <div className="kpis">
      {tiles.map(([cls, key, value]) => (
        <div key={key} className={`kpi ${cls}`}>
          <span>{t(`insights.dashboard.${key}`)}</span>
          <b className="num" data-testid={`kpi-${key}`}>
            <AnimatedMoney value={value} />
          </b>
        </div>
      ))}
    </div>
  );
}
