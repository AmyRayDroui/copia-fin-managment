'use client';

import { transactionKinds } from '@hl/ledger';
import { useTranslations } from 'next-intl';
import { Field } from '../../../components/dialog';
import {
  EMPTY_FILTERS,
  hasFilters,
  invalidRange,
  type LedgerFilters,
} from '../lib/filters';

export interface Option {
  id: string;
  label: string;
}

/** Date range, account, category and text filters. Text is debounced by the caller. */
export function FiltersBar({
  value,
  onChange,
  accounts,
  categories,
}: {
  value: LedgerFilters;
  onChange: (next: LedgerFilters) => void;
  accounts: Option[];
  categories: Option[];
}) {
  const t = useTranslations();
  const set = (patch: Partial<LedgerFilters>) =>
    onChange({ ...value, ...patch });
  const bad = invalidRange(value);
  return (
    <form
      role="search"
      aria-label={t('ledger.filters.label')}
      className="card grid grid-cols-2 gap-3.5 lg:grid-cols-4"
      onSubmit={(e) => e.preventDefault()}
    >
      <div className="col-span-2">
        <Field label={t('ledger.filters.text')}>
          <input
            type="search"
            className="input"
            value={value.text}
            placeholder={t('ledger.filters.textPlaceholder')}
            onChange={(e) => set({ text: e.target.value })}
          />
        </Field>
      </div>
      <Field label={t('ledger.filters.from')}>
        <input
          type="date"
          className="input"
          value={value.from}
          max={value.to || undefined}
          aria-invalid={bad}
          onChange={(e) => set({ from: e.target.value })}
        />
      </Field>
      <Field label={t('ledger.filters.to')}>
        <input
          type="date"
          className="input"
          value={value.to}
          min={value.from || undefined}
          aria-invalid={bad}
          onChange={(e) => set({ to: e.target.value })}
        />
      </Field>
      <Field label={t('ledger.filters.account')}>
        <select
          className="input"
          value={value.accountId}
          onChange={(e) => set({ accountId: e.target.value })}
        >
          <option value="">{t('ledger.filters.anyAccount')}</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t('ledger.filters.category')}>
        <select
          className="input"
          value={value.categoryId}
          onChange={(e) => set({ categoryId: e.target.value })}
        >
          <option value="">{t('ledger.filters.anyCategory')}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t('ledger.filters.kind')}>
        <select
          className="input"
          value={value.kind}
          onChange={(e) =>
            set({ kind: e.target.value as LedgerFilters['kind'] })
          }
        >
          <option value="">{t('ledger.filters.anyKind')}</option>
          {transactionKinds.map((k) => (
            <option key={k} value={k}>
              {t(`ledger.filters.${k}`)}
            </option>
          ))}
        </select>
      </Field>
      {bad ? (
        <p role="alert" className="font-bold text-exp col-span-2 lg:col-span-4">
          {t('ledger.filters.badRange')}
        </p>
      ) : null}
      {hasFilters(value) ? (
        <div className="col-span-2 lg:col-span-4">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onChange(EMPTY_FILTERS)}
          >
            {t('ledger.filters.clear')}
          </button>
        </div>
      ) : null}
    </form>
  );
}
