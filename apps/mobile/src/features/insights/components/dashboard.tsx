import { useQuery } from '@apollo/client/react';
import { BudgetsDocument } from '@hl/budgeting/client';
import { MonthSummaryDocument } from '@hl/insights/client';
import { CategoriesDocument } from '@hl/ledger/client';
import { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { AppText, ErrorBox, Skeleton } from '../../../components/ui';
import { recentMonths } from '../../../lib/format';
import { useErrorText } from '../../../lib/use-error-text';
import { useApp } from '../../../providers/app';
import { categoryLabel } from '../lib/labels';
import { buildSlices, type Slice } from '../lib/slices';
import { NextBills } from '../../bills/components/next-bills';
import { CategoryChart } from './category-chart';
import { KpiRow } from './kpis';
import { MonthCarousel } from './month-carousel';
import { TrendChart } from './trend';

export const CAROUSEL_MONTHS = 12;

/** Dashboard: month carousel, category donut with budget bars, KPI tiles, 6-month trend. */
export function Dashboard() {
  const { t, colors } = useApp();
  const errorText = useErrorText();
  const months = useMemo(() => recentMonths(new Date(), CAROUSEL_MONTHS), []);
  const [month, setMonth] = useState(months[months.length - 1]!);
  const [refreshing, setRefreshing] = useState(false);

  const summary = useQuery(MonthSummaryDocument, { variables: { month } });
  const budgets = useQuery(BudgetsDocument, { variables: { month } });
  const categories = useQuery(CategoriesDocument);

  // Keep showing the previous month while the next one loads, so the chart morphs instead of blinking.
  const summaryData = summary.data ?? summary.previousData;
  const budgetData = budgets.data ?? budgets.previousData;
  const categoryData = categories.data;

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

  const refetch = async () => {
    setRefreshing(true);
    await Promise.allSettled([
      summary.refetch(),
      budgets.refetch(),
      categories.refetch(),
    ]);
    setRefreshing(false);
  };

  let body;
  const failure = summary.error ?? categories.error;
  if (!summaryData || !categoryData) {
    body = failure ? (
      <ErrorBox message={errorText(failure)} onRetry={() => void refetch()} />
    ) : (
      <>
        <Skeleton height={420} />
        <Skeleton height={80} />
        <Skeleton height={200} />
      </>
    );
  } else {
    const s = summaryData.monthSummary;
    body = (
      <>
        <CategoryChart
          month={month}
          total={slices.reduce((a, c) => a + c.amount, 0)}
          slices={slices}
          labelOf={labelOf}
        />
        <KpiRow income={s.income} expense={s.expense} net={s.net} />
        {s.transfersLeftOut ? (
          <AppText size={13} color={colors.muted}>
            {t('insights.dashboard.transfers', { count: s.transfersLeftOut })}
          </AppText>
        ) : null}
        <TrendChart trend={s.trend} month={month} />
      </>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void refetch()}
          tintColor={colors.accent}
        />
      }
    >
      <MonthCarousel months={months} value={month} onChange={setMonth} />
      {body}
      <NextBills />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
});
