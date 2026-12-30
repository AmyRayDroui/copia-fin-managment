import { useMutation } from '@apollo/client/react';
import {
  SetOpeningBalanceDocument,
  type AccountRowFragment,
} from '@hl/accounts/client';
import { CheckBalanceDocument } from '@hl/ledger/client';
import { parseAmount } from '@hl/money';
import { useState } from 'react';
import { Alert } from 'react-native';
import { DayStepper, FormSheet, TextField } from '../../../components/form';
import { Button, Segmented } from '../../../components/ui';
import { formatAmount, formatDay, isolate, today } from '../../../lib/format';
import { useNetWorthSave } from '../../../lib/use-net-worth-save';
import { useApp } from '../../../providers/app';

/** A balance: how much, and whether it is money to have or to owe (nobody has to type a minus). */
function useSignedAmount(value: number | null, card: boolean) {
  const { t } = useApp();
  const [text, setText] = useState(
    value === null ? '' : String(Math.abs(value)),
  );
  const [sign, setSign] = useState<'have' | 'owe'>(
    (value === null ? card : value < 0) ? 'owe' : 'have',
  );
  const amount = parseAmount(text);
  const label = t('networth.opening.sign');
  return {
    balance:
      amount === undefined ? undefined : sign === 'owe' ? -amount + 0 : amount,
    fields: (
      <>
        <TextField
          label={t('networth.opening.amount')}
          value={text}
          keyboardType="decimal-pad"
          onChange={setText}
        />
        <Segmented
          label={label}
          value={sign}
          options={[
            { value: 'have', label: t('networth.opening.have') },
            { value: 'owe', label: t('networth.opening.owe') },
          ]}
          onChange={setSign}
        />
      </>
    ),
  };
}

interface Props {
  account: AccountRowFragment;
  onClose: () => void;
}

/** What the account had at the end of a day. */
export function OpeningSheet({ account, onClose }: Props) {
  const { t } = useApp();
  const [set] = useMutation(SetOpeningBalanceDocument);
  const { save, ...state } = useNetWorthSave(onClose);
  const { balance, fields } = useSignedAmount(
    account.openingBalance ?? null,
    account.type === 'card',
  );
  const [date, setDate] = useState(account.openingDate ?? today(new Date()));
  const accountId = account.id;
  return (
    <FormSheet
      {...state}
      title={t('networth.opening.title')}
      intro={t('networth.opening.intro', { name: isolate(account.name) })}
      onSave={
        balance === undefined
          ? undefined
          : () => save(set({ variables: { accountId, balance, date } }))
      }
      onClose={onClose}
    >
      {fields}
      <DayStepper
        label={t('networth.opening.date')}
        value={date}
        months
        onChange={setDate}
      />
      {account.openingDate ? (
        <Button
          variant="outline"
          label={t('networth.opening.forget')}
          disabled={state.busy}
          onPress={() => save(set({ variables: { accountId } }))}
        />
      ) : null}
    </FormSheet>
  );
}

/** Compares with what the bank shows; changes nothing. */
export function CheckSheet({ account, onClose }: Props) {
  const { t, locale } = useApp();
  const [check] = useMutation(CheckBalanceDocument);
  const { save, ...state } = useNetWorthSave(onClose);
  const { balance, fields } = useSignedAmount(null, account.type === 'card');
  const [date, setDate] = useState(today(new Date()));
  const compare = (balance: number) =>
    check({ variables: { accountId: account.id, date, balance } }).then(
      ({ data }) => {
        const off = data?.checkBalance.difference ?? 0;
        Alert.alert(
          t(off === 0 ? 'networth.accounts.ok' : 'networth.accounts.off', {
            amount: formatAmount(off, locale),
            date: formatDay(date, locale),
          }),
        );
      },
    );
  return (
    <FormSheet
      {...state}
      title={t('networth.check.title')}
      intro={t('networth.check.intro', { name: isolate(account.name) })}
      saveLabel={t('networth.check.save')}
      onSave={balance === undefined ? undefined : () => save(compare(balance))}
      onClose={onClose}
    >
      {fields}
      <DayStepper
        label={t('networth.opening.date')}
        value={date}
        onChange={setDate}
      />
    </FormSheet>
  );
}
