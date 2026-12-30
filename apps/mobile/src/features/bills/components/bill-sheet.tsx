import { useApolloClient, useMutation } from '@apollo/client/react';
import {
  billIntervals,
  everyKey,
  fromBillForm,
  isShortMonthEnd,
  MAX_BILL_NAME,
  MAX_BILL_PATTERN,
  toBillForm,
  type BillFields,
} from '@hl/bills';
import {
  CreateBillDocument,
  DeleteBillDocument,
  UpdateBillDocument,
} from '@hl/bills/client';
import { useState } from 'react';
import { Alert, Modal, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Chips,
  DayStepper,
  TextField,
  type Choice,
} from '../../../components/form';
import { AppText, Button, Segmented } from '../../../components/ui';
import { today } from '../../../lib/format';
import { onBillsChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';
import { useApp } from '../../../providers/app';

/** Adds a bill (perhaps from a suggestion), or edits or deletes the one with this id. */
export function BillSheet({
  id,
  from,
  accounts,
  categories,
  onClose,
}: {
  id?: string;
  from?: Omit<BillFields, 'endsOn'> & { endsOn?: string | null };
  accounts: Choice[];
  categories: Choice[];
  onClose: () => void;
}) {
  const { t, colors } = useApp();
  const errorText = useErrorText();
  const client = useApolloClient();
  const [create, creating] = useMutation(CreateBillDocument);
  const [update, updating] = useMutation(UpdateBillDocument);
  const [remove, removing] = useMutation(DeleteBillDocument);
  const [form, setForm] = useState(() => toBillForm(from, today(new Date())));
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  const input = fromBillForm(form, from);
  const error = creating.error ?? updating.error ?? removing.error;
  const busy = creating.loading || updating.loading || removing.loading;
  // An interval set through the API is kept as it is.
  const intervals = [...new Set([...billIntervals, form.everyMonths])];

  const finish = (work: Promise<unknown>) =>
    void work.then(
      () => {
        onBillsChanged(client);
        onClose();
      },
      () => undefined, // a failure shows below the form
    );
  const save = () => {
    if (!input) return;
    finish(
      id
        ? update({ variables: { id, input } })
        : create({ variables: { input } }),
    );
  };
  const confirmDelete = (billId: string) =>
    Alert.alert(
      t('bills.deleteTitle'),
      t('bills.deleteMessage', { name: form.name }),
      [
        { text: t('common.action.cancel'), style: 'cancel' },
        {
          text: t('common.action.delete'),
          style: 'destructive',
          onPress: () => finish(remove({ variables: { id: billId } })),
        },
      ],
    );

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
        >
          <AppText accessibilityRole="header" weight="extrabold" size={20}>
            {t(id ? 'bills.form.editTitle' : 'bills.form.newTitle')}
          </AppText>
          <TextField
            label={t('bills.form.name')}
            value={form.name}
            maxLength={MAX_BILL_NAME}
            onChange={(name) => set({ name })}
          />
          <TextField
            label={t('bills.form.amount')}
            value={form.amount}
            keyboardType="decimal-pad"
            onChange={(amount) => set({ amount })}
          />
          <Segmented
            label={t('bills.form.amount')}
            value={form.isEstimate ? 'estimate' : 'fixed'}
            options={[
              { value: 'fixed', label: t('bills.form.fixed') },
              { value: 'estimate', label: t('bills.form.estimate') },
            ]}
            onChange={(v) => set({ isEstimate: v === 'estimate' })}
          />
          <Chips
            label={t('bills.form.every')}
            options={intervals.map((n) => ({
              id: String(n),
              label: t(everyKey(n), { count: n }),
            }))}
            value={String(form.everyMonths)}
            onChange={(n) => set({ everyMonths: Number(n) })}
          />
          <DayStepper
            label={t('bills.form.startsOn')}
            value={form.startsOn}
            months
            onChange={(startsOn) => set({ startsOn })}
          />
          {isShortMonthEnd(form.startsOn) ? (
            <Chips
              label={t('bills.form.lastDay')}
              options={[
                { id: 'yes', label: t('bills.form.yes') },
                { id: 'no', label: t('bills.suggestions.no') },
              ]}
              value={form.lastDay ? 'yes' : 'no'}
              onChange={(v) => set({ lastDay: v === 'yes' })}
            />
          ) : null}
          <Chips
            label={t('bills.form.account')}
            options={[
              { id: '', label: t('bills.form.anyAccount') },
              ...accounts,
            ]}
            value={form.accountId}
            onChange={(accountId) => set({ accountId })}
          />
          <Chips
            label={t('bills.form.category')}
            options={categories}
            value={form.categoryId}
            onChange={(c) =>
              set({ categoryId: c === form.categoryId ? '' : c })
            }
          />
          <TextField
            label={t('bills.form.pattern')}
            hint={t('bills.form.patternHint')}
            value={form.matchPattern}
            maxLength={MAX_BILL_PATTERN}
            onChange={(matchPattern) => set({ matchPattern })}
          />
          {id ? (
            <Button
              variant="outline"
              label={t('bills.deleteTitle')}
              disabled={busy}
              onPress={() => confirmDelete(id)}
            />
          ) : null}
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
              disabled={!input || busy}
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
  actions: { flexDirection: 'row', gap: 10, padding: 16 },
  grow: { flex: 1 },
});
