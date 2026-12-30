import { StyleSheet, View } from 'react-native';
import { AppText } from '../../../components/ui';
import { formatMoney } from '../../../lib/format';
import { useApp } from '../../../providers/app';

/** Income / spent / net for the month, as three tiles. */
export function KpiRow({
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
  const { t, locale, colors } = useApp();
  const tiles = [
    ['income', income, colors.tintInc, colors.inc],
    ['expense', expense, colors.tintExp, colors.exp],
    ['net', net, colors.tintNet, colors.ink],
  ] as const;
  return (
    <View style={styles.row}>
      {tiles.map(([key, value, tint, ink]) => {
        const label = t(`insights.dashboard.${key}`);
        const money = formatMoney(value, locale);
        return (
          <View
            key={key}
            accessible
            accessibilityLabel={
              notes ? `${label}: ${money}, ${notes[key]}` : `${label}: ${money}`
            }
            style={[styles.tile, { backgroundColor: tint }]}
          >
            <AppText size={13} color={colors.muted} numberOfLines={1}>
              {label}
            </AppText>
            <AppText
              weight="extrabold"
              size={18}
              color={ink}
              adjustsFontSizeToFit
              numberOfLines={1}
            >
              {money}
            </AppText>
            {notes ? (
              <AppText size={12} color={colors.muted}>
                {notes[key]}
              </AppText>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, borderRadius: 18, padding: 12, gap: 2 },
});
