'use client';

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
import { CreateBillDocument, UpdateBillDocument } from '@hl/bills/client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Field, FormDialog } from '../../../components/dialog';
import { today } from '../../../lib/format';
import { onBillsChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';

interface Option {
  id: string;
  label: string;
}

/** Adds a bill (perhaps from a suggestion), or edits the one with this id. */
export function BillForm({
  id,
  from,
  accounts,
  categories,
  onClose,
}: {
  id?: string;
  from?: Omit<BillFields, 'endsOn'> & { endsOn?: string | null };
  accounts: Option[];
  categories: Option[];
  onClose: () => void;
}) {
  const t = useTranslations();
  const errorText = useErrorText();
  const client = useApolloClient();
  const [create, creating] = useMutation(CreateBillDocument);
  const [update, updating] = useMutation(UpdateBillDocument);
  const [form, setForm] = useState(() => toBillForm(from, today(new Date())));
  const [invalid, setInvalid] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  const error = creating.error ?? updating.error;
  // An interval set through the API is kept as it is.
  const intervals = [...new Set([...billIntervals, form.everyMonths])];

  const submit = () => {
    const input = fromBillForm(form, from);
    setInvalid(!input);
    if (!input) return;
    void (
      id
        ? update({ variables: { id, input } })
        : create({ variables: { input } })
    ).then(
      () => {
        onBillsChanged(client);
        onClose();
      },
      () => undefined, // a failure shows in the dialog
    );
  };

  return (
    <FormDialog
      title={t(id ? 'bills.form.editTitle' : 'bills.form.newTitle')}
      submitLabel={t('common.action.save')}
      onSubmit={submit}
      onCancel={onClose}
      busy={creating.loading || updating.loading}
      error={
        invalid ? t('bills.errors.INVALID_BILL') : error && errorText(error)
      }
    >
      <Field label={t('bills.form.name')}>
        <input
          className="input"
          required
          autoFocus
          maxLength={MAX_BILL_NAME}
          value={form.name}
          onChange={(e) => set({ name: e.target.value })}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3.5">
        <Field label={t('bills.form.amount')}>
          <input
            className="input num"
            inputMode="decimal"
            autoComplete="off"
            required
            value={form.amount}
            onChange={(e) => set({ amount: e.target.value })}
          />
        </Field>
        <Field label={t('bills.form.every')}>
          <select
            className="input"
            value={form.everyMonths}
            onChange={(e) => set({ everyMonths: Number(e.target.value) })}
          >
            {intervals.map((n) => (
              <option key={n} value={n}>
                {t(everyKey(n), { count: n })}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid gap-0.5">
        <label className="flex items-center gap-2 font-bold">
          <input
            type="checkbox"
            checked={form.isEstimate}
            aria-describedby="estimate-hint"
            onChange={(e) => set({ isEstimate: e.target.checked })}
          />
          {t('bills.form.estimate')}
        </label>
        <span id="estimate-hint" className="text-sm text-muted">
          {t('bills.form.estimateHint')}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3.5">
        <Field label={t('bills.form.startsOn')}>
          <input
            type="date"
            className="input"
            required
            value={form.startsOn}
            onChange={(e) => set({ startsOn: e.target.value })}
          />
        </Field>
        <Field label={t('bills.form.endsOn')}>
          <input
            type="date"
            className="input"
            min={form.startsOn}
            value={form.endsOn}
            onChange={(e) => set({ endsOn: e.target.value })}
          />
        </Field>
      </div>
      {form.startsOn && isShortMonthEnd(form.startsOn) ? (
        <label className="flex items-center gap-2 font-bold">
          <input
            type="checkbox"
            checked={form.lastDay}
            onChange={(e) => set({ lastDay: e.target.checked })}
          />
          {t('bills.form.lastDay')}
        </label>
      ) : null}
      <div className="grid grid-cols-2 gap-3.5">
        <Field label={t('bills.form.account')}>
          <select
            className="input"
            value={form.accountId}
            onChange={(e) => set({ accountId: e.target.value })}
          >
            <option value="">{t('bills.form.anyAccount')}</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('bills.form.category')}>
          <select
            className="input"
            value={form.categoryId}
            onChange={(e) => set({ categoryId: e.target.value })}
          >
            <option value="">{t('bills.form.noCategory')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label={t('bills.form.pattern')} hint={t('bills.form.patternHint')}>
        <input
          className="input"
          maxLength={MAX_BILL_PATTERN}
          value={form.matchPattern}
          onChange={(e) => set({ matchPattern: e.target.value })}
        />
      </Field>
    </FormDialog>
  );
}
