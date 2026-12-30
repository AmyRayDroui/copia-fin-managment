import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import {
  ConfirmDraftDocument,
  DraftsDocument,
  type TransactionRowFragment,
} from '@hl/ledger/client';
import { StyleSheet, View } from 'react-native';
import { AppText, Button, Card } from '../../../components/ui';
import { formatAmount, formatDay, isolate } from '../../../lib/format';
import { onTransactionsChanged } from '../../../lib/live/handlers';
import { useApp } from '../../../providers/app';

/** The newest purchase from a connected app that waits for its bank row; the next one follows. */
export function DraftCard({
  accountName,
  onDelete,
  onError,
}: {
  accountName: (id: string) => string;
  onDelete: (tx: TransactionRowFragment) => void;
  onError: (error: unknown) => void;
}) {
  const { t, locale, colors } = useApp();
  const client = useApolloClient();
  const { data } = useQuery(DraftsDocument);
  const [confirm, { loading }] = useMutation(ConfirmDraftDocument);
  const list = data?.drafts ?? [];
  const tx = list[0];
  if (!tx) return null;
  const description = tx.description || t('ledger.drafts.noStore');
  return (
    <Card style={styles.card}>
      <AppText accessibilityRole="header" weight="extrabold" size={18}>
        {t('ledger.drafts.title')}
        {list.length > 1 ? ` (${list.length})` : ''}
      </AppText>
      <AppText weight="bold">
        {`${isolate(description)} · ${formatAmount(tx.amount, locale)}`}
      </AppText>
      <AppText size={13} color={colors.muted}>
        {`${formatDay(tx.date, locale)} · ${isolate(accountName(tx.accountId))}`}
      </AppText>
      <AppText size={13} color={colors.muted}>
        {`${t('ledger.drafts.intro')} ${t('ledger.drafts.confirmHint')}`}
      </AppText>
      <View style={styles.actions}>
        <Button
          variant="outline"
          label={t('ledger.drafts.confirm')}
          disabled={loading}
          onPress={() =>
            void confirm({ variables: { id: tx.id, description } })
              .catch(onError)
              .then(() => onTransactionsChanged(client))
          }
        />
        <Button
          variant="outline"
          label={t('common.action.delete')}
          disabled={loading}
          onPress={() => onDelete({ ...tx, description })}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10 },
  actions: { flexDirection: 'row', gap: 10 },
});
