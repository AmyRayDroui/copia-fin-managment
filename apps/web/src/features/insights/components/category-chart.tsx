'use client';

import type { Locale } from '@hl/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { BudgetBar } from '../../budgeting/components/budget-bar';
import { Segmented } from '../../../components/segmented';
import { cn } from '../../../lib/cn';
import { formatMoney, formatPercent, monthLabel } from '../../../lib/format';
import type { Shape } from '../lib/pie';
import type { Slice } from '../lib/slices';
import { AnimatedMoney } from './animated-money';
import { PieChart } from './pie-chart';

/** The dashboard's main card: donut/pie of spending by category with a budget-aware legend. */
export function CategoryChart({
  month,
  total,
  slices,
  labelOf,
}: {
  month: string;
  total: number;
  slices: Slice[];
  /** Display name for a slice (category name, translated system key, or "Other"). */
  labelOf: (slice: Slice) => string;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const [shape, setShape] = useState<Shape>('donut');
  const [active, setActive] = useState<string | null>(null);
  const money = (v: number) => formatMoney(v, locale);
  const current = slices.find((s) => s.key === active);
  const chartLabel = `${t('insights.dashboard.title')}: ${slices
    .map((s) => `${labelOf(s)} ${money(s.amount)}`)
    .join(', ')}`;

  return (
    <section className="card hero" aria-labelledby="hero-title">
      <div className="hero-h">
        <h2 id="hero-title">{t('insights.dashboard.title')}</h2>
        <Segmented
          label={t('insights.dashboard.shape')}
          value={shape}
          options={[
            { value: 'donut', label: t('insights.dashboard.donut') },
            { value: 'pie', label: t('insights.dashboard.pie') },
          ]}
          onChange={setShape}
        />
      </div>
      <div>
        {slices.length === 0 ? (
          <p className="pie-cap" role="status">
            {t('insights.dashboard.empty')}
          </p>
        ) : (
          <>
            <PieChart
              slices={slices}
              shape={shape}
              active={active}
              onActive={setActive}
              label={chartLabel}
              center={
                <>
                  <small>
                    {current
                      ? labelOf(current)
                      : monthLabel(month, locale, 'long')}
                  </small>
                  <b className="num">
                    {current ? (
                      money(current.amount)
                    ) : (
                      <AnimatedMoney value={total} />
                    )}
                  </b>
                </>
              }
            />
            {shape === 'pie' ? (
              <p className="pie-cap">
                {current ? (
                  <>
                    <b>{labelOf(current)}</b> ·{' '}
                    <span className="num">
                      {money(current.amount)} ·{' '}
                      {formatPercent(current.fraction, locale)}
                    </span>
                  </>
                ) : (
                  <>
                    {t('insights.dashboard.expense')}:{' '}
                    <b className="num">{money(total)}</b>
                  </>
                )}
              </p>
            ) : null}
          </>
        )}
      </div>
      <div
        className="legend"
        onMouseLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
      >
        {slices.map((s) => (
          <div
            key={s.key}
            className={cn('item', s.key === active && 'on')}
            tabIndex={0}
            onMouseEnter={() => setActive(s.key)}
            onFocus={() => setActive(s.key)}
          >
            <i style={{ background: `var(--c${s.color})` }} />
            <div>
              <div className="nm">
                <span>{labelOf(s)}</span>
                <span>{formatPercent(s.fraction, locale)}</span>
              </div>
              <BudgetBar
                planned={s.planned}
                actual={s.amount}
                color={s.color}
              />
            </div>
            <span className="amt num">{money(s.amount)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
