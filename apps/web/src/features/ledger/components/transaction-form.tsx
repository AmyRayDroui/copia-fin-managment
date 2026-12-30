'use client';

import { useApolloClient, useMutation } from '@apollo/client/react';
import {
  CreateTransactionDocument,
  UpdateManualTransactionDocument,
  type TransactionRowFragment,
} from '@hl/ledger/client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Field, FormDialog } from '../../../components/dialog';
import { Segmented } from '../../../components/segmented';
import { today } from '../../../lib/format';
import { onTransactionsChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';
import { parseAmount } from '../../settings/lib/forms';
import type { Option } from './filters';

/** Adds a transaction by hand, or edits one that was. */
export function TransactionForm({
  tx,
  accounts,
  defaultAccount,
  categories,
  onClose,
}: {
  /** The row being edited; none = a new one. */
  tx?: TransactionRowFragment;
  accounts: Option[];
  defaultAccount: string;
  categories: Option[];
  onClose: () => void;
}) {
  const t = useTranslations();
  const errorText = useErrorText();
  const client = useApolloClient();
  const [create, creating] = useMutation(CreateTransactionDocument);
  const [update, updating] = useMutation(UpdateManualTransactionDocument);
  const [form, setForm] = useState({
    amount: tx ? String(Math.abs(tx.amount)) : '',
    direction: tx && tx.amount > 0 ? ('in' as const) : ('out' as const),
    accountId: tx?.accountId ?? defaultAccount,
    date: tx?.date ?? today(new Date()),
    description: tx?.description ?? '',
    categoryId: tx?.categoryId ?? '',
    note: tx?.note ?? '',
  });
  const [badAmount, setBadAmount] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  const error = creating.error ?? updating.error;

  const submit = () => {
    const amount = parseAmount(form.amount);
    setBadAmount(!amount);
    if (!amount) return;
    const input = {
      accountId: form.accountId,
      date: form.date,
      amount: form.direction === 'out' ? -amount : amount,
      description:
        form.description.trim() ||
        (categories.find((c) => c.id === form.categoryId)?.label ??
          t('ledger.categories.uncategorized')),
      categoryId: form.categoryId || null,
      note: form.note.trim() || null,
    };
    void (
      tx
        ? update({ variables: { id: tx.id, input } })
        : create({ variables: { input } })
    ).then(
      () => {
        onTransactionsChanged(client);
        onClose();
      },
      () => undefined, // a failure shows in the dialog
    );
  };

  return (
    <FormDialog
      title={t(tx ? 'ledger.entry.editTitle' : 'ledger.entry.add')}
      submitLabel={t('common.action.save')}
      onSubmit={submit}
      onCancel={onClose}
      busy={creating.loading || updating.loading}
      error={
        badAmount ? t('ledger.entry.badAmount') : error && errorText(error)
      }
    >
      {tx ? null : (
        <p className="text-sm text-muted">{t('ledger.entry.hint')}</p>
      )}
      <div className="flex flex-wrap items-end gap-3.5">
        <div className="min-w-[140px] flex-1">
          <Field label={t('ledger.entry.amount')}>
            <input
              className="input num"
              inputMode="decimal"
              autoComplete="off"
              autoFocus
              required
              value={form.amount}
              aria-invalid={badAmount}
              onChange={(e) => set({ amount: e.target.value })}
            />
          </Field>
        </div>
        <Segmented
          label={t('ledger.entry.direction')}
          value={form.direction}
          options={[
            { value: 'out', label: t('ledger.entry.out') },
            { value: 'in', label: t('ledger.entry.in') },
          ]}
          onChange={(direction) => set({ direction })}
        />
      </div>
      <div className="grid grid-cols-2 gap-3.5">
        <Field label={t('ledger.entry.account')}>
          <select
            className="input"
            value={form.accountId}
            onChange={(e) => set({ accountId: e.target.value })}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('ledger.entry.date')}>
          <input
            type="date"
            className="input"
            required
            value={form.date}
            onChange={(e) => set({ date: e.target.value })}
          />
        </Field>
      </div>
      <Field label={t('ledger.entry.category')}>
        <select
          className="input"
          value={form.categoryId}
          onChange={(e) => set({ categoryId: e.target.value })}
        >
          <option value="">{t('ledger.categories.uncategorized')}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </Field>
      <Field
        label={t('ledger.entry.description')}
        hint={t('ledger.entry.descriptionHint')}
      >
        <input
          className="input"
          maxLength={200}
          value={form.description}
          onChange={(e) => set({ description: e.target.value })}
        />
      </Field>
      <Field label={t('ledger.entry.note')}>
        <input
          className="input"
          maxLength={1000}
          value={form.note}
          onChange={(e) => set({ note: e.target.value })}
        />
      </Field>
    </FormDialog>
  );
}
