import { useQuery } from '@apollo/client/react';
import { billsRange, groupOccurrences, shiftDays } from '@hl/bills';
import { BillOccurrencesDocument } from '@hl/bills/client';
import { StyleSheet, View } from 'react-native';
import { AppText, Card } from '../../../components/ui';
import { today } from '../../../lib/format';
import { useApp } from '../../../providers/app';
import { billText } from '../lib/text';

const SOON_DAYS = 30;
const SHOWN = 4;

/** Dashboard card: overdue bills, then the ones of the next 30 days. Nothing when there are none. */
export function NextBills() {
  const { t, locale, colors } = useApp();
  const now = today(new Date());
  const text = billText(t, locale, now);
  const { data } = useQuery(BillOccurrencesDocument, {
    variables: billsRange(now),
  });
  const { overdue, upcoming } = groupOccurrences(
    data?.billOccurrences ?? [],
    now,
  );
  const limit = shiftDays(now, SOON_DAYS);
  const soon = [...overdue, ...upcoming.filter((o) => o.dueDate <= limit)];
  if (soon.length === 0) return null;
  const rest = soon.length - SHOWN;
  return (
    <Card style={styles.card}>
      <AppText accessibilityRole="header" weight="extrabold" size={18}>
        {t('bills.next.title')}
      </AppText>
      {soon.slice(0, SHOWN).map((o) => (
        <View key={o.id} style={styles.row}>
          <View style={styles.grow}>
            <AppText weight="bold">{o.bill.name}</AppText>
            <AppText
              size={13}
              color={o.dueDate < now ? colors.exp : colors.muted}
            >
              {text.due(o)}
            </AppText>
          </View>
          <AppText weight="bold">{text.amount(o.bill)}</AppText>
        </View>
      ))}
      {rest > 0 ? (
        <AppText size={13} color={colors.muted}>
          {t('bills.next.more', { count: rest })}
        </AppText>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1 },
});
