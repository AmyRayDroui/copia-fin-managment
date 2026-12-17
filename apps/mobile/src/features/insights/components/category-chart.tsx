import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, Card, MIN_TARGET } from '../../../components/ui';
import { formatMoney, formatPercent, monthLabel } from '../../../lib/format';
import { useApp } from '../../../providers/app';
import { BudgetBar } from '../../budgeting/components/budget-bar';
import type { Slice } from '../lib/slices';
import { Donut } from './donut';

/** The dashboard's main card: donut of spending by category with a budget-aware legend. */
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
  const { t, locale, colors } = useApp();
  const [active, setActive] = useState<string | null>(null);
  const money = (v: number) => formatMoney(v, locale);
  const current = slices.find((s) => s.key === active);
  const chartLabel = `${t('insights.dashboard.title')}: ${slices
    .map((s) => `${labelOf(s)} ${money(s.amount)}`)
    .join(', ')}`;

  return (
    <Card style={styles.card}>
      <AppText accessibilityRole="header" weight="extrabold" size={20}>
        {t('insights.dashboard.title')}
      </AppText>
      {slices.length === 0 ? (
        <AppText accessibilityRole="text" color={colors.muted}>
          {t('insights.dashboard.empty')}
        </AppText>
      ) : (
        <>
          <Donut
            slices={slices}
            active={active}
            label={chartLabel}
            center={
              <>
                <AppText size={13} color={colors.muted} numberOfLines={1}>
                  {current
                    ? labelOf(current)
                    : monthLabel(month, locale, 'long')}
                </AppText>
                <AppText weight="extrabold" size={22} numberOfLines={1}>
                  {money(current ? current.amount : total)}
                </AppText>
              </>
            }
          />
          <View style={styles.legend}>
            {slices.map((s) => (
              <Pressable
                key={s.key}
                accessibilityRole="button"
                accessibilityState={{ selected: s.key === active }}
                accessibilityLabel={`${labelOf(s)}, ${money(s.amount)}, ${formatPercent(s.fraction, locale)}`}
                onPress={() => setActive(s.key === active ? null : s.key)}
                style={styles.item}
              >
                <View
                  style={[
                    styles.swatch,
                    { backgroundColor: colors.c[s.color] },
                  ]}
                />
                <View style={styles.grow}>
                  <View style={styles.name}>
                    <AppText weight="bold" size={15} numberOfLines={1}>
                      {labelOf(s)}
                    </AppText>
                    <AppText size={13} color={colors.muted}>
                      {formatPercent(s.fraction, locale)}
                    </AppText>
                  </View>
                  <BudgetBar
                    planned={s.planned}
                    actual={s.amount}
                    color={s.color}
                  />
                </View>
                <AppText weight="extrabold" size={15}>
                  {money(s.amount)}
                </AppText>
              </Pressable>
            ))}
          </View>
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 14 },
  legend: { gap: 4 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: MIN_TARGET,
    paddingVertical: 4,
  },
  swatch: { width: 12, height: 12, borderRadius: 6 },
  grow: { flex: 1 },
  name: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
});
