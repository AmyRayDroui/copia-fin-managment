import { useQuery } from '@apollo/client/react';
import {
  YearSummaryDocument,
  type YearSummaryQuery,
} from '@hl/insights/client';
import { CategoriesDocument } from '@hl/ledger/client';
import { useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import {
  AppText,
  Button,
  Card,
  ErrorBox,
  Skeleton,
} from '../../../components/ui';
import { formatDay, formatMoney } from '../../../lib/format';
import { useErrorText } from '../../../lib/use-error-text';
import { useApp } from '../../../providers/app';
import { categoryLabel } from '../lib/labels';
import { KpiRow } from './kpis';
import { TrendChart } from './trend';

type Summary = YearSummaryQuery['yearSummary'];

function Categories({
  kind,
  summary,
  labelOf,
}: {
  kind: 'income' | 'expense';
  summary: Summary;
  labelOf: (id: string | null) => string;
}) {
  const { t, locale, colors } = useApp();
  const rows = summary.byCategory.filter((c) => c.kind === kind);
  if (rows.length === 0) return null;
  return (
    <Card style={styles.card}>
      <AppText accessibilityRole="header" weight="extrabold" size={17}>
        {t(`insights.dashboard.${kind}`)}
      </AppText>
      {rows.map((c) => (
        <View key={c.categoryId} accessible style={styles.row}>
          <AppText weight="bold" style={styles.grow}>
            {labelOf(c.categoryId)}
          </AppText>
          <View style={styles.end}>
            <AppText weight="bold">{formatMoney(c.total, locale)}</AppText>
            {summary.previous ? (
              <AppText size={12} color={colors.muted}>
                {t('insights.year.before', {
                  amount: formatMoney(c.previous, locale),
                  year: String(summary.year - 1),
                })}
              </AppText>
            ) : null}
          </View>
        </View>
      ))}
    </Card>
  );
}

/** One year: its totals next to the year before, month by month and by category. */
export function Year({ children }: { children: ReactNode }) {
  const { t, locale, colors } = useApp();
  const errorText = useErrorText();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [refreshing, setRefreshing] = useState(false);
  const query = useQuery(YearSummaryDocument, { variables: { year } });
  const categories = useQuery(CategoriesDocument);
  const s = (query.data ?? query.previousData)?.yearSummary;
  const failure = (!query.data && query.error) || categories.error;
  const refetch = async () => {
    setRefreshing(true);
    await Promise.allSettled([query.refetch(), categories.refetch()]);
    setRefreshing(false);
  };
  const labelOf = (id: string | null) =>
    categoryLabel(
      categories.data?.categories.find((c) => c.id === id),
      t,
    );

  let body;
  if (failure) {
    body = (
      <ErrorBox message={errorText(failure)} onRetry={() => void refetch()} />
    );
  } else if (!s || !categories.data) {
    body = (
      <>
        <Skeleton height={90} />
        <Skeleton height={220} />
        <Skeleton height={320} />
      </>
    );
  } else if (s.byCategory.length === 0) {
    body = (
      <Card>
        <AppText>{t('insights.year.empty', { year: String(s.year) })}</AppText>
      </Card>
    );
  } else {
    const before = String(s.year - 1);
    const note = (value: number) =>
      t('insights.year.before', {
        amount: formatMoney(value, locale),
        year: before,
      });
    const compared = !s.previous
      ? t('insights.year.first', { year: before })
      : s.previousTo.endsWith('-12-31')
        ? null
        : t('insights.year.partial', {
            year: before,
            date: formatDay(s.previousTo, locale),
          });
    body = (
      <>
        <KpiRow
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
        {[
          compared,
          s.transfersLeftOut
            ? t('insights.dashboard.transfers', { count: s.transfersLeftOut })
            : null,
        ].map((text) =>
          text ? (
            <AppText key={text} size={13} color={colors.muted}>
              {text}
            </AppText>
          ) : null,
        )}
        <TrendChart title={t('insights.year.months')} trend={s.months} />
        <Categories kind="expense" summary={s} labelOf={labelOf} />
        <Categories kind="income" summary={s} labelOf={labelOf} />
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
      {children}
      <View style={styles.years}>
        <Button
          variant="outline"
          label="−"
          accessibilityLabel={t('insights.year.previousYear')}
          onPress={() => setYear(year - 1)}
        />
        <AppText weight="extrabold" size={20} accessibilityLiveRegion="polite">
          {String(year)}
        </AppText>
        <Button
          variant="outline"
          label="+"
          accessibilityLabel={t('insights.year.nextYear')}
          disabled={year >= thisYear}
          onPress={() => setYear(year + 1)}
        />
      </View>
      {body}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  years: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  card: { gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  grow: { flex: 1 },
  end: { alignItems: 'flex-end' },
});
