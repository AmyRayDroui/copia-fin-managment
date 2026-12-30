import { useMutation } from '@apollo/client/react';
import { MAX_GOAL_NAME } from '@hl/goals';
import {
  AddContributionDocument,
  CreateGoalDocument,
  DeleteContributionDocument,
  DeleteGoalDocument,
  UpdateGoalDocument,
  type GoalRowFragment,
} from '@hl/goals/client';
import { parseAmount } from '@hl/money';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import {
  Chips,
  DayStepper,
  FormSheet,
  TextField,
} from '../../../components/form';
import { AppText, Button, Segmented } from '../../../components/ui';
import { formatAmount, formatDay, isolate, today } from '../../../lib/format';
import { useNetWorthSave } from '../../../lib/use-net-worth-save';
import { useApp } from '../../../providers/app';

export interface Option {
  id: string;
  name: string;
}

/** Adds a goal, or edits or deletes the given one. */
export function GoalSheet({
  goal,
  accounts,
  assets,
  onClose,
}: {
  goal?: GoalRowFragment;
  accounts: readonly Option[];
  assets: readonly Option[];
  onClose: () => void;
}) {
  const { t } = useApp();
  const [create] = useMutation(CreateGoalDocument);
  const [update] = useMutation(UpdateGoalDocument);
  const [remove] = useMutation(DeleteGoalDocument);
  const { save, ...state } = useNetWorthSave(onClose);
  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(goal ? String(goal.target) : '');
  const [date, setDate] = useState(goal?.targetDate ?? null);
  const [follows, setFollows] = useState(
    goal?.linkedAccountId ?? goal?.linkedHoldingId ?? '',
  );
  const amount = parseAmount(target);
  const submit = () => {
    const among = (rows: readonly Option[]) =>
      rows.some((r) => r.id === follows) ? follows : null;
    const input = {
      name: name.trim(),
      target: amount!,
      targetDate: date,
      linkedAccountId: among(accounts),
      linkedHoldingId: among(assets),
    };
    save(
      goal
        ? update({ variables: { id: goal.id, input } })
        : create({ variables: { input } }),
    );
  };
  const confirmDelete = (g: GoalRowFragment) =>
    Alert.alert(
      t('goals.delete.title'),
      t('goals.delete.message', { name: g.name }),
      [
        { text: t('common.action.cancel'), style: 'cancel' },
        {
          text: t('common.action.delete'),
          style: 'destructive',
          onPress: () => save(remove({ variables: { id: g.id } })),
        },
      ],
    );
  return (
    <FormSheet
      {...state}
      title={t(goal ? 'goals.form.editTitle' : 'goals.form.newTitle')}
      onSave={name.trim() && amount ? submit : undefined}
      onClose={onClose}
    >
      <TextField
        label={t('goals.form.name')}
        value={name}
        maxLength={MAX_GOAL_NAME}
        onChange={setName}
      />
      <TextField
        label={t('goals.form.target')}
        value={target}
        keyboardType="decimal-pad"
        onChange={setTarget}
      />
      <Segmented
        label={t('goals.form.date')}
        value={date ? 'date' : 'none'}
        options={[
          { value: 'none', label: t('goals.form.noDate') },
          { value: 'date', label: t('goals.form.withDate') },
        ]}
        onChange={(v) => setDate(v === 'date' ? today(new Date()) : null)}
      />
      {date ? (
        <DayStepper
          label={t('goals.form.date')}
          value={date}
          months
          onChange={setDate}
        />
      ) : null}
      <Chips
        label={t('goals.form.source')}
        options={[
          { id: '', label: t('goals.form.byHand') },
          ...[...accounts, ...assets].map((o) => ({ id: o.id, label: o.name })),
        ]}
        value={follows}
        onChange={setFollows}
      />
      {goal ? (
        <Button
          variant="outline"
          label={t('goals.delete.title')}
          disabled={state.busy}
          onPress={() => confirmDelete(goal)}
        />
      ) : null}
    </FormSheet>
  );
}

/** Puts money aside for a goal or takes some out, and shows what was recorded so far. */
export function ContributeSheet({
  goal,
  onClose,
}: {
  goal: GoalRowFragment;
  onClose: () => void;
}) {
  const { t, locale } = useApp();
  const [add] = useMutation(AddContributionDocument);
  const [remove] = useMutation(DeleteContributionDocument);
  const { save, ...state } = useNetWorthSave(onClose);
  const [text, setText] = useState('');
  const [direction, setDirection] = useState<'in' | 'out'>('in');
  const [date, setDate] = useState(today(new Date()));
  const typed = parseAmount(text);
  const submit = (amount: number) =>
    save(
      add({
        variables: {
          goalId: goal.id,
          date,
          amount: direction === 'out' ? -amount : amount,
        },
      }),
    );
  return (
    <FormSheet
      {...state}
      title={t('goals.contribute.title', { name: isolate(goal.name) })}
      onSave={typed ? () => submit(typed) : undefined}
      onClose={onClose}
    >
      <TextField
        label={t('goals.contribute.amount')}
        value={text}
        keyboardType="decimal-pad"
        onChange={setText}
      />
      <Segmented
        label={t('goals.contribute.direction')}
        value={direction}
        options={[
          { value: 'in', label: t('goals.contribute.in') },
          { value: 'out', label: t('goals.contribute.out') },
        ]}
        onChange={setDirection}
      />
      <DayStepper
        label={t('goals.contribute.date')}
        value={date}
        onChange={setDate}
      />
      {goal.contributions.map((c) => {
        const amount = formatAmount(c.amount, locale);
        const day = formatDay(c.date, locale);
        return (
          <View key={c.id} style={styles.row}>
            <AppText>{day}</AppText>
            <View style={styles.grow}>
              <AppText weight="bold">{amount}</AppText>
            </View>
            <Button
              variant="outline"
              label={t('common.action.delete')}
              accessibilityLabel={t('goals.contribute.remove', {
                amount,
                date: day,
              })}
              disabled={state.busy}
              onPress={() => save(remove({ variables: { id: c.id } }))}
            />
          </View>
        );
      })}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  grow: { flex: 1 },
});
