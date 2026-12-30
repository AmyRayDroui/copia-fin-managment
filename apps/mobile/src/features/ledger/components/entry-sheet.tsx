import { useApolloClient, useMutation } from '@apollo/client/react';
import {
  CreateTransactionDocument,
  UpdateManualTransactionDocument,
  type TransactionRowFragment,
} from '@hl/ledger/client';
import { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, Button, MIN_TARGET, Segmented } from '../../../components/ui';
import { formatDay, today } from '../../../lib/format';
import { onTransactionsChanged } from '../../../lib/live/handlers';
import { fontFamily } from '../../../lib/theme/tokens';
import { useErrorText } from '../../../lib/use-error-text';
import { useApp } from '../../../providers/app';
import { KEYS, press, shiftDay, toInput, type Entry } from '../lib/entry';

export interface Choice {
  id: string;
  label: string;
}

/** Wrapping pills to pick one of a few: an account or a category. */
function Chips({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Choice[];
  value: string | null;
  onChange: (id: string) => void;
}) {
  const { colors } = useApp();
  return (
    <View style={styles.group}>
      <AppText weight="bold" size={14} color={colors.muted}>
        {label}
      </AppText>
      <View accessibilityRole="radiogroup" style={styles.chips}>
        {options.map((o) => {
          const selected = o.id === value;
          return (
            <Pressable
              key={o.id}
              accessibilityRole="radio"
              accessibilityLabel={o.label}
              accessibilityState={{ selected }}
              onPress={() => onChange(o.id)}
              style={[
                styles.chip,
                {
                  backgroundColor: selected ? colors.accent : colors.card,
                  borderColor: selected ? colors.accent : colors.line,
                },
              ]}
            >
              <AppText
                weight="bold"
                size={14}
                color={selected ? colors.onAccent : colors.ink}
              >
                {o.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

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
  const { t, locale, colors } = useApp();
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
          <View style={styles.group}>
            <AppText weight="bold" size={14} color={colors.muted}>
              {t('ledger.entry.date')}
            </AppText>
            <View style={styles.date}>
              <Button
                variant="outline"
                label="−"
                accessibilityLabel={t('ledger.entry.previousDay')}
                onPress={() => set({ date: shiftDay(entry.date, -1) })}
              />
              <AppText weight="bold">{formatDay(entry.date, locale)}</AppText>
              <Button
                variant="outline"
                label="+"
                accessibilityLabel={t('ledger.entry.nextDay')}
                onPress={() => set({ date: shiftDay(entry.date, 1) })}
              />
            </View>
          </View>
          <View style={styles.group}>
            <AppText weight="bold" size={14} color={colors.muted}>
              {t('ledger.entry.description')}
            </AppText>
            <TextInput
              accessibilityLabel={t('ledger.entry.description')}
              accessibilityHint={t('ledger.entry.descriptionHint')}
              value={entry.description}
              maxLength={200}
              onChangeText={(description) => set({ description })}
              style={[
                styles.input,
                {
                  borderColor: colors.line,
                  backgroundColor: colors.card,
                  color: colors.ink,
                  fontFamily: fontFamily(locale, 'regular'),
                },
              ]}
            />
          </View>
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
  group: { gap: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: MIN_TARGET,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
  },
  date: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  input: {
    minHeight: MIN_TARGET,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 16,
  },
  actions: { flexDirection: 'row', gap: 10, padding: 16 },
  grow: { flex: 1 },
});
