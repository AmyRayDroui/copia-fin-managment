import { useApolloClient, useMutation } from '@apollo/client/react';
import {
  CreateTransactionDocument,
  UpdateManualTransactionDocument,
  type TransactionRowFragment,
} from '@hl/ledger/client';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Chips,
  DayStepper,
  TextField,
  type Choice,
} from '../../../components/form';
import { AppText, Button, Segmented } from '../../../components/ui';
import { today } from '../../../lib/format';
import { onTransactionsChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';
import { useApp } from '../../../providers/app';
import { KEYS, press, toInput, type Entry } from '../lib/entry';

/** Amount first, on a keypad; then a category and Save. The rest already has a sensible value. */
export function EntrySheet({
  tx,
  accounts,
  defaultAccount,
  categories,
  onClose,
}: {
  /** The row being edited; none = a new one. */
  tx?: TransactionRowFragment;
  accounts: Choice[];
  defaultAccount: string;
  categories: Choice[];
  onClose: () => void;
}) {
  const { t, colors } = useApp();
  const errorText = useErrorText();
  const client = useApolloClient();
  const [create, creating] = useMutation(CreateTransactionDocument);
  const [update, updating] = useMutation(UpdateManualTransactionDocument);
  const [entry, setEntry] = useState<Entry>({
    amount: tx ? String(Math.abs(tx.amount)) : '',
    direction: tx && tx.amount > 0 ? 'in' : 'out',
    accountId: tx?.accountId ?? defaultAccount,
    date: tx?.date ?? today(new Date()),
    description: tx?.description ?? '',
    categoryId: tx?.categoryId ?? null,
  });
  const set = (patch: Partial<Entry>) => setEntry({ ...entry, ...patch });

  const input = toInput(
    entry,
    categories.find((c) => c.id === entry.categoryId)?.label ??
      t('ledger.categories.uncategorized'),
  );
  const error = creating.error ?? updating.error;
  const save = () => {
    if (!input) return;
    (tx
      ? update({ variables: { id: tx.id, input } })
      : create({ variables: { input } })
    ).then(
      () => {
        onTransactionsChanged(client);
        onClose();
      },
      () => undefined, // a failure shows below the form
    );
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
        >
          <AppText accessibilityRole="header" weight="extrabold" size={20}>
            {t(tx ? 'ledger.entry.editTitle' : 'ledger.entry.add')}
          </AppText>
          <AppText
            weight="extrabold"
            size={44}
            accessibilityLabel={`${t('ledger.entry.amount')}: ${entry.amount || '0'}`}
            accessibilityLiveRegion="polite"
            style={styles.amount}
          >
            {entry.amount || '0'}
          </AppText>
          <View style={styles.keypad}>
            {KEYS.map((k) => (
              <Pressable
                key={k}
                accessibilityRole="button"
                accessibilityLabel={k === 'erase' ? t('ledger.entry.erase') : k}
                onPress={() => set({ amount: press(entry.amount, k) })}
                style={({ pressed }) => [
                  styles.key,
                  {
                    backgroundColor: pressed ? colors.soft : colors.card,
                    borderColor: colors.line,
                  },
                ]}
              >
                <AppText weight="bold" size={22}>
                  {k === 'erase' ? '⌫' : k}
                </AppText>
              </Pressable>
            ))}
          </View>
          <Segmented
            label={t('ledger.entry.direction')}
            value={entry.direction}
            options={[
              { value: 'out', label: t('ledger.entry.out') },
              { value: 'in', label: t('ledger.entry.in') },
            ]}
            onChange={(direction) => set({ direction })}
          />
          <Chips
            label={t('ledger.entry.account')}
            options={accounts}
            value={entry.accountId}
            onChange={(accountId) => set({ accountId })}
          />
          <Chips
            label={t('ledger.entry.category')}
            options={categories}
            value={entry.categoryId}
            onChange={(id) =>
              set({ categoryId: id === entry.categoryId ? null : id })
            }
          />
          <DayStepper
            label={t('ledger.entry.date')}
            value={entry.date}
            onChange={(date) => set({ date })}
          />
          <TextField
            label={t('ledger.entry.description')}
            hint={t('ledger.entry.descriptionHint')}
            value={entry.description}
            maxLength={200}
            onChange={(description) => set({ description })}
          />
          {error ? (
            <AppText accessibilityRole="alert" weight="bold" color={colors.exp}>
              {errorText(error)}
            </AppText>
          ) : null}
        </ScrollView>
        <View style={styles.actions}>
          <Button
            variant="outline"
            label={t('common.action.cancel')}
            onPress={onClose}
          />
          <View style={styles.grow}>
            <Button
              label={t('common.action.save')}
              disabled={!input || creating.loading || updating.loading}
              onPress={save}
            />
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, gap: 14 },
  amount: { textAlign: 'center' },
  // A keypad reads 1 2 3 in every language.
  keypad: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, direction: 'ltr' },
  key: {
    flexGrow: 1,
    flexBasis: '30%',
    minHeight: 52,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: { flexDirection: 'row', gap: 10, padding: 16 },
  grow: { flex: 1 },
});
