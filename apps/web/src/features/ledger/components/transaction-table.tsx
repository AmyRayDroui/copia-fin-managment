'use client';

import type { Locale } from '@hl/i18n';
import type { TransactionRowFragment } from '@hl/ledger/client';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import { cn } from '../../../lib/cn';
import { formatAmount, formatDay } from '../../../lib/format';
import { checkState, type Selection } from '../lib/selection';
import type { Option } from './filters';

/** Accessible transactions table: labelled checkboxes and one category select per row. */
export function TransactionTable({
  rows,
  selected,
  accountName,
  categories,
  busy,
  onToggle,
  onToggleAll,
  onCategorize,
  onOpen,
}: {
  rows: readonly TransactionRowFragment[];
  selected: Selection;
  accountName: (id: string) => string;
  categories: Option[];
  busy: boolean;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  /** `null` = uncategorized. */
  onCategorize: (tx: TransactionRowFragment, categoryId: string | null) => void;
  onOpen: (tx: TransactionRowFragment) => void;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const all = useRef<HTMLInputElement>(null);
  const ids = rows.map((r) => r.id);
  const { checked, partial } = checkState(selected, ids);
  useEffect(() => {
    if (all.current) all.current.indeterminate = partial;
  }, [partial]);

  return (
    <div className="card tbl-wrap !p-3">
      <table className="tbl" aria-busy={busy}>
        <caption className="sr-only">
          {t('ledger.transactions.caption')}
        </caption>
        <thead>
          <tr>
            <th scope="col">
              <input
                ref={all}
                type="checkbox"
                className="chk"
                checked={checked}
                aria-label={t('ledger.transactions.selectAll')}
                onChange={onToggleAll}
              />
            </th>
            <th scope="col">{t('ledger.transactions.date')}</th>
            <th scope="col">{t('ledger.transactions.description')}</th>
            <th scope="col">{t('ledger.transactions.account')}</th>
            <th scope="col">{t('ledger.transactions.category')}</th>
            <th scope="col" className="end">
              {t('ledger.transactions.amount')}
            </th>
            <th scope="col">
              <span className="sr-only">
                {t('ledger.transactions.details')}
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((tx) => (
            <tr key={tx.id} data-selected={selected.has(tx.id)}>
              <td>
                <input
                  type="checkbox"
                  className="chk"
                  checked={selected.has(tx.id)}
                  aria-label={t('ledger.transactions.selectRow', {
                    description: tx.description,
                  })}
                  onChange={() => onToggle(tx.id)}
                />
              </td>
              <td className="num whitespace-nowrap">
                {formatDay(tx.date, locale)}
              </td>
              <td className="desc">
                {tx.description}
                {tx.merchant || tx.note ? (
                  <small>
                    {[tx.merchant, tx.note].filter(Boolean).join(' · ')}
                  </small>
                ) : null}
              </td>
              <td>{accountName(tx.accountId)}</td>
              <td>
                {tx.kind === 'transfer' ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="pill">{t('ledger.transfer.marker')}</span>
                    {tx.counterpartAccountId
                      ? t(
                          tx.amount < 0
                            ? 'ledger.transfer.to'
                            : 'ledger.transfer.from',
                          { account: accountName(tx.counterpartAccountId) },
                        )
                      : null}
                  </span>
                ) : (
                  <select
                    className="input"
                    value={tx.categoryId ?? ''}
                    aria-label={t('ledger.transactions.categoryFor', {
                      description: tx.description,
                    })}
                    onChange={(e) => onCategorize(tx, e.target.value || null)}
                  >
                    <option value="">
                      {t('ledger.categories.uncategorized')}
                    </option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                )}
              </td>
              <td
                className={cn(
                  'end num font-bold whitespace-nowrap',
                  tx.kind === 'transfer'
                    ? 'text-muted'
                    : tx.amount < 0
                      ? 'out'
                      : 'in',
                )}
              >
                <bdi>{formatAmount(tx.amount, locale, tx.currency)}</bdi>
              </td>
              <td>
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-label={t('ledger.transactions.detailsFor', {
                    description: tx.description,
                  })}
                  onClick={() => onOpen(tx)}
                >
                  <span aria-hidden="true">⋯</span>
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
