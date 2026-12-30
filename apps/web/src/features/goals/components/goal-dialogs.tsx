'use client';

import { useApolloClient, useMutation } from '@apollo/client/react';
import { MAX_GOAL_NAME } from '@hl/goals';
import {
  AddContributionDocument,
  CreateGoalDocument,
  DeleteContributionDocument,
  UpdateGoalDocument,
  type GoalRowFragment,
} from '@hl/goals/client';
import type { Locale } from '@hl/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Field, FormDialog } from '../../../components/dialog';
import { formatAmount, formatDay, isolate, today } from '../../../lib/format';
import { onNetWorthChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';
import { parseAmount } from '@hl/money';

export interface Option {
  id: string;
  name: string;
}

/** Adds a goal, or edits the given one. */
export function GoalForm({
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
  const t = useTranslations();
  const errorText = useErrorText();
  const client = useApolloClient();
  const [create, creating] = useMutation(CreateGoalDocument);
  const [update, updating] = useMutation(UpdateGoalDocument);
  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(goal ? String(goal.target) : '');
  const [date, setDate] = useState(goal?.targetDate ?? '');
  /** `account:<id>`, `holding:<id>`, or nothing: by hand. */
  const [source, setSource] = useState(
    goal?.linkedAccountId
      ? `account:${goal.linkedAccountId}`
      : goal?.linkedHoldingId
        ? `holding:${goal.linkedHoldingId}`
        : '',
  );
  const [invalid, setInvalid] = useState(false);
  const error = creating.error ?? updating.error;
  const linked = (kind: string) =>
    source.startsWith(`${kind}:`) ? source.slice(kind.length + 1) : null;

  const submit = () => {
    const amount = parseAmount(target);
    const ok = name.trim() !== '' && amount !== undefined && amount > 0;
    setInvalid(!ok);
    if (!ok) return;
    const input = {
      name: name.trim(),
      target: amount,
      targetDate: date || null,
      linkedAccountId: linked('account'),
      linkedHoldingId: linked('holding'),
    };
    void (
      goal
        ? update({ variables: { id: goal.id, input } })
        : create({ variables: { input } })
    ).then(
      () => {
        onNetWorthChanged(client);
        onClose();
      },
      () => undefined, // shown in the dialog
    );
  };
  const options = (kind: string, rows: readonly Option[]) =>
    rows.map((r) => (
      <option key={r.id} value={`${kind}:${r.id}`}>
        {r.name}
      </option>
    ));
  return (
    <FormDialog
      title={t(goal ? 'goals.form.editTitle' : 'goals.form.newTitle')}
      submitLabel={t('common.action.save')}
      onSubmit={submit}
      onCancel={onClose}
      busy={creating.loading || updating.loading}
      error={
        invalid ? t('goals.errors.INVALID_GOAL') : error && errorText(error)
      }
    >
      <Field label={t('goals.form.name')}>
        <input
          className="input"
          required
          autoFocus
          maxLength={MAX_GOAL_NAME}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3.5">
        <Field label={t('goals.form.target')}>
          <input
            className="input num"
            inputMode="decimal"
            autoComplete="off"
            required
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
        </Field>
        <Field label={t('goals.form.date')}>
          <input
            type="date"
            className="input"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
      </div>
      <Field label={t('goals.form.source')}>
        <select
          className="input"
          value={source}
          onChange={(e) => setSource(e.target.value)}
        >
          <option value="">{t('goals.form.byHand')}</option>
          {accounts.length > 0 ? (
            <optgroup label={t('goals.form.accounts')}>
              {options('account', accounts)}
            </optgroup>
          ) : null}
          {assets.length > 0 ? (
            <optgroup label={t('goals.form.holdings')}>
              {options('holding', assets)}
            </optgroup>
          ) : null}
        </select>
      </Field>
    </FormDialog>
  );
}

/** Puts money aside for a goal or takes some out, and shows what was recorded so far. */
export function ContributeDialog({
  goal,
  onClose,
}: {
  goal: GoalRowFragment;
  onClose: () => void;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const errorText = useErrorText();
  const client = useApolloClient();
  const [add, adding] = useMutation(AddContributionDocument);
  const [remove, removing] = useMutation(DeleteContributionDocument);
  const [text, setText] = useState('');
  const [out, setOut] = useState(false);
  const [date, setDate] = useState(today(new Date()));
  const [invalid, setInvalid] = useState(false);
  const error = adding.error ?? removing.error;
  const submit = () => {
    const amount = parseAmount(text);
    setInvalid(!amount);
    if (!amount) return;
    void add({
      variables: { goalId: goal.id, date, amount: out ? -amount : amount },
    }).then(
      () => {
        onNetWorthChanged(client);
        onClose();
      },
      () => undefined, // shown in the dialog
    );
  };
  return (
    <FormDialog
      title={t('goals.contribute.title', { name: isolate(goal.name) })}
      submitLabel={t('common.action.save')}
      onSubmit={submit}
      onCancel={onClose}
      busy={adding.loading || removing.loading}
      error={
        invalid ? t('goals.errors.INVALID_GOAL') : error && errorText(error)
      }
    >
      <div className="grid grid-cols-2 gap-3.5">
        <Field label={t('goals.contribute.amount')}>
          <input
            className="input num"
            inputMode="decimal"
            autoComplete="off"
            autoFocus
            required
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </Field>
        <Field label={t('goals.contribute.direction')}>
          <select
            className="input"
            value={out ? 'out' : 'in'}
            onChange={(e) => setOut(e.target.value === 'out')}
          >
            <option value="in">{t('goals.contribute.in')}</option>
            <option value="out">{t('goals.contribute.out')}</option>
          </select>
        </Field>
      </div>
      <Field label={t('goals.contribute.date')}>
        <input
          type="date"
          className="input"
          required
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </Field>
      {goal.contributions.length > 0 ? (
        <details>
          <summary className="cursor-pointer text-sm font-bold">
            {t('goals.contribute.history', {
              count: goal.contributions.length,
            })}
          </summary>
          <ul className="max-h-[220px] overflow-y-auto">
            {goal.contributions.map((c) => {
              const amount = formatAmount(c.amount, locale);
              const day = formatDay(c.date, locale);
              return (
                <li key={c.id} className="rowi">
                  <span className="flex-1 text-sm text-muted">{day}</span>
                  <span className="num font-bold">{amount}</span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={removing.loading}
                    aria-label={t('goals.contribute.remove', {
                      amount,
                      date: day,
                    })}
                    onClick={() =>
                      void remove({ variables: { id: c.id } }).then(
                        () => onNetWorthChanged(client),
                        () => undefined, // shown in the dialog
                      )
                    }
                  >
                    {t('common.action.delete')}
                  </button>
                </li>
              );
            })}
          </ul>
        </details>
      ) : null}
    </FormDialog>
  );
}
