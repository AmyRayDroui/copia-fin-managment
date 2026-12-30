'use client';

import type { Locale } from '@hl/i18n';
import { dir } from '@hl/i18n';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { monthLabel } from '../../../lib/format';
import { TREND_VIEW, trendGeometry, type TrendMonth } from '../lib/trend';

/** Income vs. spending bars per month; the selected one, if any, is emphasised. Mirrored in RTL. */
export function TrendChart({
  title,
  trend,
  month,
  action,
  children,
}: {
  title: string;
  trend: TrendMonth[];
  month?: string;
  /** Next to the title. */
  action?: ReactNode;
  children?: ReactNode;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const geo = trendGeometry(trend, month ?? '', dir(locale) === 'rtl');
  const { width, height } = TREND_VIEW;
  return (
    <section className="card trend">
      <div className="flex flex-wrap items-baseline justify-between gap-2.5">
        <h2>{title}</h2>
        {action}
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title}>
        {geo.gridY.map((y, i) => (
          <line
            key={i}
            x1={12}
            x2={width - 12}
            y1={y}
            y2={y}
            stroke="currentColor"
            strokeOpacity={0.2}
            strokeDasharray={i === 0 ? undefined : '2 4'}
          />
        ))}
        {geo.bars.map((b, i) => {
          const dim = b.selected || !month ? 1 : 0.5;
          const delay = { animationDelay: `${i * 60}ms` };
          return (
            <g key={b.month}>
              <rect
                className="bar-r"
                rx={5}
                {...b.income}
                fill="var(--inc)"
                opacity={dim * 0.8}
                style={delay}
              />
              <rect
                className="bar-r"
                rx={5}
                {...b.expense}
                fill="var(--exp)"
                opacity={dim}
                style={delay}
              />
              <text
                x={b.labelX}
                y={height - 7}
                textAnchor="middle"
                style={
                  b.selected
                    ? { fill: 'var(--ink)', fontWeight: 800 }
                    : undefined
                }
              >
                {monthLabel(b.month, locale)}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="lg">
        <span>
          <i style={{ background: 'var(--inc)' }} />
          {t('insights.dashboard.income')}
        </span>
        <span>
          <i style={{ background: 'var(--exp)' }} />
          {t('insights.dashboard.expense')}
        </span>
      </div>
      {children}
    </section>
  );
}
