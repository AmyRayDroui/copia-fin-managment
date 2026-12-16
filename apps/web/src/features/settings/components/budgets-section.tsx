'use client';

import { useMutation, useQuery } from '@apollo/client/react';
import { BudgetsDocument, SetBudgetDocument } from '@hl/budgeting/client';
import type { Locale } from '@hl/i18n';
import { CategoriesDocument } from '@hl/ledger/client';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { shiftMonth } from '@hl/budgeting';
import {
  formatMoney,
  monthLabel,
  monthYear,
  recentMonths,
} from '../../../lib/format';
import { useErrorText } from '../../../lib/use-error-text';
import { categoryLabel } from '../../insights/lib/labels';
import { parseAmount } from '../lib/forms';
import { Section } from './section';

function BudgetRow({
  categoryId,
  label,
  month,
  planned,
  actual,
}: {
  categoryId: string;
  label: string;
  month: string;
  planned: number | undefined;
  actual: number | undefined;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const errorText = useErrorText();
  const [set, state] = useMutation(SetBudgetDocument, {
    refetchQueries: ['Budgets'],
    awaitRefetchQueries: true,
  });
  const [draft, setDraft] = useState<string>();
  const [invalid, setInvalid] = useState(false);
  const [saved, setSaved] = useState(false);
  const text = draft ?? (planned === undefined ? '' : String(planned));
  const id = `budget-${categoryId}`;

  const save = () => {
    const value = parseAmount(text);
    setInvalid(value === undefined);
    if (value === undefined) return;
    setSaved(false);
    void set({
      variables: { input: { categoryId, month, planned: value } },
    }).then(
      () => {
        setDraft(undefined);
        setSaved(true);
      },
      () => {},
    );
  };

  return (
    <li className="rowi">
      <label htmlFor={id} className="min-w-[140px] flex-1 font-bold">
        {label}
        {actual === undefined ? null : (
          <span className="block text-sm font-medium text-muted">
            {t('budgeting.settings.spent', {
              amount: formatMoney(actual, locale),
            })}
          </span>
        )}
      </label>
      <input
        id={id}
        className="input max-w-[140px]"
        inputMode="decimal"
        value={text}
        placeholder={t('budgeting.settings.none')}
        aria-invalid={invalid}
        onChange={(e) => {
          setDraft(e.target.value);
          setSaved(false);
        }}
        onKeyDown={(e) => e.key === 'Enter' && save()}
      />
      <button
        type="button"
        className="btn btn-sm"
        disabled={state.loading || draft === undefined}
        onClick={save}
      >
        {t('common.action.save')}
      </button>
      <span
        role="status"
        className="min-w-[70px] text-sm font-bold text-inc empty:hidden"
      >
        {saved ? t('budgeting.settings.saved') : ''}
      </span>
      {invalid ? (
        <span role="alert" className="text-sm font-bold text-exp">
          {t('budgeting.errors.INVALID_BUDGET')}
        </span>
      ) : null}
      {state.error ? (
        <span role="alert" className="text-sm font-bold text-exp">
          {errorText(state.error)}
        </span>
      ) : null}
    </li>
  );
}

/** One planned amount per expense category, for the chosen month. */
export function BudgetsSection() {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const errorText = useErrorText();
  const months = useMemo(() => {
    const recent = recentMonths(new Date(), 12);
    return [...recent, shiftMonth(recent.at(-1)!, 1)];
  }, []);
  const [month, setMonth] = useState(months[months.length - 2]!);
  const budgets = useQuery(BudgetsDocument, { variables: { month } });
  const categories = useQuery(CategoriesDocument);
  const planned = new Map(
    budgets.data?.budgets.map((b) => [b.categoryId, b]) ?? [],
  );
  const expense = (categories.data?.categories ?? []).filter(
    (c) => c.kind === 'expense',
  );
  const error = budgets.error ?? categories.error;

  return (
    <Section
      title={t('budgeting.settings.title')}
      loading={!(budgets.data && categories.data) && !error}
      error={
        error && !(budgets.data && categories.data)
          ? errorText(error)
          : undefined
      }
      onRetry={() => {
        void budgets.refetch();
        void categories.refetch();
      }}
      action={
        <label className="flex items-center gap-2 text-sm font-bold">
          {t('budgeting.settings.month')}
          <select
            className="input !w-auto"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          >
            {months.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m, locale, 'long')} {monthYear(m, locale)}
              </option>
            ))}
          </select>
        </label>
      }
    >
      <p className="text-sm text-muted">{t('budgeting.settings.intro')}</p>
      <ul>
        {expense.map((c) => (
          <BudgetRow
            key={`${month}-${c.id}`}
            categoryId={c.id}
            label={categoryLabel(c, t)}
            month={month}
            planned={planned.get(c.id)?.planned}
            actual={planned.get(c.id)?.actual}
          />
        ))}
      </ul>
    </Section>
  );
}
