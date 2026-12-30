'use client';

import { useApolloClient, useMutation } from '@apollo/client/react';
import {
  SetOpeningBalanceDocument,
  type AccountRowFragment,
} from '@hl/accounts/client';
import type { Locale } from '@hl/i18n';
import { CheckBalanceDocument } from '@hl/ledger/client';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Field, FormDialog } from '../../../components/dialog';
import { useToast } from '../../../components/toaster';
import { formatAmount, formatDay, isolate, today } from '../../../lib/format';
import { onNetWorthChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';
import {
  fromSignedAmount,
  SignedAmountField,
  toSignedAmount,
} from './signed-amount';

interface Props {
  account: AccountRowFragment;
  onClose: () => void;
}

/** What the account had at the end of a day. */
export function OpeningDialog({ account, onClose }: Props) {
  const t = useTranslations();
  const errorText = useErrorText();
  const client = useApolloClient();
  const [save, saving] = useMutation(SetOpeningBalanceDocument);
  const [amount, setAmount] = useState(() =>
    toSignedAmount(account.openingBalance ?? null, account.type === 'card'),
  );
  const [date, setDate] = useState(account.openingDate ?? today(new Date()));
  const [invalid, setInvalid] = useState(false);
  const run = (opening: { balance: number; date: string } | null) =>
    void save({ variables: { accountId: account.id, ...opening } }).then(
      () => {
        onNetWorthChanged(client);
        onClose();
      },
      () => undefined, // shown in the dialog
    );
  return (
    <FormDialog
      title={t('networth.opening.title')}
      submitLabel={t('common.action.save')}
      onSubmit={() => {
        const balance = fromSignedAmount(amount);
        setInvalid(balance === undefined);
        if (balance !== undefined) run({ balance, date });
      }}
      onCancel={onClose}
      busy={saving.loading}
      error={
        invalid
          ? t('ledger.errors.INVALID_BALANCE')
          : saving.error && errorText(saving.error)
      }
    >
      <p className="text-sm text-muted">
        {t('networth.opening.intro', { name: isolate(account.name) })}
      </p>
      <SignedAmountField value={amount} onChange={setAmount} />
      <Field
        label={t('networth.opening.date')}
        hint={t('networth.opening.hint')}
      >
        <input
          type="date"
          className="input"
          required
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </Field>
      {account.openingDate ? (
        <button
          type="button"
          className="btn btn-sm justify-self-start"
          disabled={saving.loading}
          onClick={() => run(null)}
        >
          {t('networth.opening.forget')}
        </button>
      ) : null}
    </FormDialog>
  );
}

/** Compares with what the bank shows; changes nothing. */
export function CheckDialog({ account, onClose }: Props) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const errorText = useErrorText();
  const toast = useToast();
  const client = useApolloClient();
  const [check, checking] = useMutation(CheckBalanceDocument);
  const [amount, setAmount] = useState(() =>
    toSignedAmount(null, account.type === 'card'),
  );
  const [date, setDate] = useState(today(new Date()));
  const [invalid, setInvalid] = useState(false);
  const submit = () => {
    const balance = fromSignedAmount(amount);
    setInvalid(balance === undefined);
    if (balance === undefined) return;
    void check({ variables: { accountId: account.id, date, balance } }).then(
      ({ data }) => {
        const off = data?.checkBalance.difference ?? 0;
        toast.push(
          off === 0 ? 'success' : 'error',
          t(off === 0 ? 'networth.accounts.ok' : 'networth.accounts.off', {
            amount: formatAmount(off, locale),
            date: formatDay(date, locale),
          }),
        );
        onNetWorthChanged(client);
        onClose();
      },
      () => undefined, // shown in the dialog
    );
  };
  return (
    <FormDialog
      title={t('networth.check.title')}
      submitLabel={t('networth.check.save')}
      onSubmit={submit}
      onCancel={onClose}
      busy={checking.loading}
      error={
        invalid
          ? t('ledger.errors.INVALID_BALANCE')
          : checking.error && errorText(checking.error)
      }
    >
      <p className="text-sm text-muted">
        {t('networth.check.intro', { name: isolate(account.name) })}
      </p>
      <SignedAmountField value={amount} onChange={setAmount} />
      <Field label={t('networth.opening.date')}>
        <input
          type="date"
          className="input"
          required
          min={account.openingDate ?? undefined}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}
