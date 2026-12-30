'use client';

import { useQuery } from '@apollo/client/react';
import type { Locale } from '@hl/i18n';
import {
  YearSummaryDocument,
  type YearSummaryQuery,
} from '@hl/insights/client';
import { CategoriesDocument } from '@hl/ledger/client';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';
import { ErrorBox } from '../../../components/error-box';
import { cn } from '../../../lib/cn';
import { formatDay, formatMoney, monthLabel } from '../../../lib/format';
import { useErrorText } from '../../../lib/use-error-text';
import { categoryLabel } from '../lib/labels';
import { KpiTiles } from './kpi-tiles';
import { TrendChart } from './trend-chart';

type Summary = YearSummaryQuery['yearSummary'];

/** The numbers behind the bars; each month opens its transactions. */
function Months({ months }: { months: Summary['months'] }) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  return (
    <details className="mt-3">
      <summary className="cursor-pointer font-bold">
        {t('insights.year.numbers')}
      </summary>
      <div className="overflow-x-auto">
        <table className="nw-table">
          <thead>
            <tr>
              <th scope="col">{t('insights.year.month')}</th>
              {(['income', 'expense', 'net'] as const).map((k) => (
                <th key={k} scope="col">
                  {t(`insights.dashboard.${k}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.month}>
                <th scope="row">
                  <Link
                    className="underline"
                    href={`/transactions?month=${m.month}`}
                  >
                    {monthLabel(m.month, locale, 'long')}
                  </Link>
                </th>
                {[m.income, m.expense, m.net].map((v, i) => (
                  <td key={i} className="num">
                    {formatMoney(v, locale)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function Categories({
  kind,
  summary,
  labelOf,
}: {
  kind: 'income' | 'expense';
  summary: Summary;
  labelOf: (id: string | null) => string;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const rows = summary.byCategory.filter((c) => c.kind === kind);
  if (rows.length === 0) return null;
  return (
    <table className="tbl year-tbl">
      <caption className="text-start font-extrabold">
        {t(`insights.dashboard.${kind}`)}
      </caption>
      <thead>
        <tr>
          <th scope="col">{t('insights.year.category')}</th>
          <th scope="col" className="end num">
            {summary.year}
          </th>
          {summary.previous ? (
            <th scope="col" className="end num">
              {summary.year - 1}
            </th>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {rows.map((c) => (
          <tr key={c.categoryId}>
            <th scope="row">
              <bdi>{labelOf(c.categoryId)}</bdi>
            </th>
            <td className="end num">{formatMoney(c.total, locale)}</td>
            {summary.previous ? (
              <td className="end num text-muted">
                {formatMoney(c.previous, locale)}
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** One year: its totals next to the year before, month by month and by category. */
export function Year() {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const errorText = useErrorText();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const query = useQuery(YearSummaryDocument, { variables: { year } });
  const categories = useQuery(CategoriesDocument);
  const s = (query.data ?? query.previousData)?.yearSummary;
  const stale = !query.data;
  const failure = (!query.data && query.error) || categories.error;
  const labelOf = (id: string | null) =>
    categoryLabel(
      categories.data?.categories.find((c) => c.id === id),
      t,
    );

  let body;
  if (failure) {
    body = (
      <ErrorBox
        message={errorText(failure)}
        onRetry={() => {
          void query.refetch();
          void categories.refetch();
        }}
      />
    );
  } else if (!s || !categories.data) {
    body = (
      <div aria-busy="true" className="grid gap-5">
        <div className="skeleton h-28" />
        <div className="skeleton h-[260px]" />
        <div className="skeleton h-[420px]" />
      </div>
    );
  } else if (s.byCategory.length === 0) {
    body = (
      <p className="card">
        {t('insights.year.empty', { year: String(s.year) })}
      </p>
    );
  } else {
    const before = String(s.year - 1);
    const note = (value: number) =>
      t('insights.year.before', {
        amount: formatMoney(value, locale),
        year: before,
      });
    body = (
      <div
        className={cn(
          'grid grid-cols-1 gap-5 transition-opacity',
          stale && 'opacity-60',
        )}
        aria-busy={stale}
      >
        <KpiTiles
          income={s.income}
          expense={s.expense}
          net={s.net}
          notes={
            s.previous
              ? {
                  income: note(s.previous.income),
                  expense: note(s.previous.expense),
                  net: note(s.previous.net),
                }
              : undefined
          }
        />
        <div className="grid gap-1 text-sm text-muted">
          {!s.previous ? (
            <p>{t('insights.year.first', { year: before })}</p>
          ) : s.previousTo.endsWith('-12-31') ? null : (
            <p>
              {t('insights.year.partial', {
                year: before,
                date: formatDay(s.previousTo, locale),
              })}
            </p>
          )}
          <p>
            {s.transfersLeftOut ? (
              <>
                {t('insights.dashboard.transfers', {
                  count: s.transfersLeftOut,
                })}{' '}
              </>
            ) : null}
            <Link
              className="font-bold underline"
              href={`/transactions?year=${s.year}`}
            >
              {t('insights.year.transactions')}
            </Link>
          </p>
        </div>
        <TrendChart title={t('insights.year.months')} trend={s.months}>
          <Months months={s.months} />
        </TrendChart>
        <section className="card grid gap-5" aria-labelledby="year-categories">
          <h2 id="year-categories" className="text-lg font-extrabold">
            {t('insights.year.categories')}
          </h2>
          <Categories kind="expense" summary={s} labelOf={labelOf} />
          <Categories kind="income" summary={s} labelOf={labelOf} />
        </section>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold tracking-tight">
          {t('insights.year.title')}
        </h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="arrow"
            aria-label={t('insights.year.previousYear')}
            onClick={() => setYear(year - 1)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
          <b className="num text-xl" aria-live="polite">
            {year}
          </b>
          <button
            type="button"
            className="arrow"
            aria-label={t('insights.year.nextYear')}
            disabled={year >= thisYear}
            onClick={() => setYear(year + 1)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>
      </div>
      {body}
    </div>
  );
}
