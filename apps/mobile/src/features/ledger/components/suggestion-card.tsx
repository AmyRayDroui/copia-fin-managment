import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import {
  AcceptSuggestionDocument,
  DismissSuggestionDocument,
  SuggestionsDocument,
} from '@hl/ledger/client';
import { StyleSheet, View } from 'react-native';
import { AppText, Button, Card } from '../../../components/ui';
import { formatAmount, formatDay, isolate } from '../../../lib/format';
import { onTransactionsChanged } from '../../../lib/live/handlers';
import { useApp } from '../../../providers/app';

/** The newest likely transfer, waiting for a yes or a no; the next one follows. */
export function SuggestionCard({
  accountName,
  onError,
}: {
  accountName: (id: string) => string;
  onError: (error: unknown) => void;
}) {
  const { t, locale, colors } = useApp();
  const client = useApolloClient();
  const { data } = useQuery(SuggestionsDocument);
  const [accept, accepting] = useMutation(AcceptSuggestionDocument);
  const [dismiss, dismissing] = useMutation(DismissSuggestionDocument);
  const list = data?.suggestions ?? [];
  const [out, into] = list[0]?.transactions ?? [];
  if (!list[0] || !out) return null;
  const { id, counterpartAccountId, chargeCount, chargesFrom, chargesTo } =
    list[0];

  const day = (d: string) => formatDay(d, locale);
  const common = {
    amount: formatAmount(-out.amount, locale),
    from: isolate(accountName(out.accountId)),
    to: isolate(accountName(counterpartAccountId)),
  };
  const text = into
    ? t('ledger.suggestions.pair', {
        ...common,
        fromDate: day(out.date),
        toDate: day(into.date),
      })
    : t('ledger.suggestions.settlement', {
        ...common,
        date: day(out.date),
        count: chargeCount ?? 0,
        start: day(chargesFrom ?? out.date),
        end: day(chargesTo ?? out.date),
      });
  const answer = (run: typeof accept | typeof dismiss) =>
    void run({ variables: { id } })
      .catch(onError)
      .then(() => onTransactionsChanged(client));
  const busy = accepting.loading || dismissing.loading;

  return (
    <Card style={styles.card}>
      <AppText accessibilityRole="header" weight="extrabold" size={18}>
        {t('ledger.suggestions.title')}
        {list.length > 1 ? ` (${list.length})` : ''}
      </AppText>
      <AppText>{text}</AppText>
      <AppText size={13} color={colors.muted}>
        {t('ledger.suggestions.intro')}
      </AppText>
      <View style={styles.actions}>
        <Button
          label={t('ledger.suggestions.yes')}
          disabled={busy}
          onPress={() => answer(accept)}
        />
        <Button
          variant="outline"
          label={t('ledger.suggestions.no')}
          disabled={busy}
          onPress={() => answer(dismiss)}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10 },
  actions: { flexDirection: 'row', gap: 10 },
});
