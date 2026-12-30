'use client';

import { useQuery } from '@apollo/client/react';
import { BudgetsDocument } from '@hl/budgeting/client';
import { MonthSummaryDocument } from '@hl/insights/client';
import { CategoriesDocument } from '@hl/ledger/client';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { NextBills } from '../../bills/components/next-bills';
import { cn } from '../../../lib/cn';
import { errorCode, errorMessageKey } from '../../../lib/errors';
import { recentMonths } from '../../../lib/format';
import { categoryLabel } from '../lib/labels';
import { buildSlices, type Slice } from '../lib/slices';
import { CategoryChart } from './category-chart';
import { KpiTiles } from './kpi-tiles';
import { MonthCarousel } from './month-carousel';
import { TrendChart } from './trend-chart';

export const CAROUSEL_MONTHS = 12;

function Skeleton() {
  return (
    <div aria-busy="true" className="grid grid-cols-1 gap-5">
      <div className="skeleton h-[420px]" />
      <div className="grid gap-3.5 md:grid-cols-3">
        <div className="skeleton h-24" />
        <div className="skeleton h-24" />
        <div className="skeleton h-24" />
      </div>
      <div className="skeleton h-[260px]" />
    </div>
  );
}

/** Dashboard: month carousel, category donut/pie with budget bars, KPI tiles, 6-month trend. */
export function Dashboard() {
  const t = useTranslations();
  const months = useMemo(() => recentMonths(new Date(), CAROUSEL_MONTHS), []);
  const [month, setMonth] = useState(months[months.length - 1]!);

  const summary = useQuery(MonthSummaryDocument, { variables: { month } });
  const budgets = useQuery(BudgetsDocument, { variables: { month } });
  const categories = useQuery(CategoriesDocument);

  // Keep showing the previous month while the next one loads, so the chart morphs instead of blinking.
  const summaryData = summary.data ?? summary.previousData;
  const budgetData = budgets.data ?? budgets.previousData;
  const categoryData = categories.data;
  // The month the shown data belongs to: lags `month` until the new month's data arrives.
  const shown = useRef(month);
  if (summary.data) shown.current = month;
  const stale = !summary.data;

  const slices = useMemo(
    () =>
      summaryData
        ? buildSlices(
            summaryData.monthSummary.byCategory,
            budgetData?.budgets ?? [],
          )
        : [],
    [summaryData, budgetData],
  );

  const labelOf = (slice: Slice) =>
    slice.isOther
      ? t('insights.dashboard.other')
      : categoryLabel(
          categoryData?.categories.find((c) => c.id === slice.categoryId),
          t,
        );

  let body;
  const failure = summary.error ?? categories.error;
  if (!summaryData || !categoryData) {
    if (failure) {
      const key = errorMessageKey(errorCode(failure), t.has);
      body = (
        <div className="card" role="alert">
          <p>{key ? t(key) : t('common.state.error')}</p>
          <button
            type="button"
            className="seg mt-3"
            onClick={() => {
              void summary.refetch();
              void categories.refetch();
            }}
          >
            <span className="px-3 py-1.5 font-bold">
              {t('common.state.retry')}
            </span>
          </button>
        </div>
      );
    } else {
      body = <Skeleton />;
    }
  } else {
    const s = summaryData.monthSummary;
    body = (
      <div
        className={cn('grid gap-5 transition-opacity', stale && 'opacity-60')}
        aria-busy={stale}
      >
        <KpiTiles income={s.income} expense={s.expense} net={s.net} />
        {s.transfersLeftOut ? (
          <p className="text-sm text-muted">
            {t('insights.dashboard.transfers', { count: s.transfersLeftOut })}{' '}
            <Link
              className="font-bold underline"
              href={`/transactions?month=${s.month}&kind=transfer`}
            >
              {t('insights.dashboard.showTransfers')}
            </Link>
          </p>
        ) : null}
        <CategoryChart
          month={shown.current}
          total={slices.reduce((a, c) => a + c.amount, 0)}
          slices={slices}
          labelOf={labelOf}
        />
        <TrendChart
          title={t('insights.dashboard.trend')}
          trend={s.trend}
          month={shown.current}
          action={
            <Link className="font-bold underline" href="/year">
              {t('insights.year.open')}
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-5">
      <MonthCarousel months={months} value={month} onChange={setMonth} />
      {body}
      <NextBills />
    </div>
  );
}
