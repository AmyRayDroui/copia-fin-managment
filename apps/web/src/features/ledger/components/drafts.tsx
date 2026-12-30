'use client';

import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import type { Locale } from '@hl/i18n';
import {
  ConfirmDraftDocument,
  DraftsDocument,
  type TransactionRowFragment,
} from '@hl/ledger/client';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useToast } from '../../../components/toaster';
import { formatAmount, formatDay } from '../../../lib/format';
import { onTransactionsChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';
import type { Option } from './filters';

const FIRST = 3;

/** Purchases from a connected app, until the bank's own row replaces them. Hidden when empty. */
export function Drafts({
  accountName,
  categories,
  onCategorize,
  onDelete,
}: {
  accountName: (id: string) => string;
  categories: Option[];
  onCategorize: (tx: TransactionRowFragment, categoryId: string | null) => void;
  onDelete: (tx: TransactionRowFragment) => void;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const errorText = useErrorText();
  const toast = useToast();
  const client = useApolloClient();
  const { data } = useQuery(DraftsDocument);
  const [run, { loading }] = useMutation(ConfirmDraftDocument);
  const [all, setAll] = useState(false);
  const list = data?.drafts ?? [];
  if (list.length === 0) return null;
  const shown = all ? list : list.slice(0, FIRST);
  const confirm = (id: string, description: string) =>
    void run({ variables: { id, description } }).then(
      () => onTransactionsChanged(client),
      (error: unknown) => {
        toast.push('error', errorText(error));
        onTransactionsChanged(client); // its bank row may just have arrived
      },
    );
  return (
    <section className="card grid gap-3" aria-labelledby="drafts">
      <h2 id="drafts" className="text-lg font-extrabold">
        {t('ledger.drafts.title')}
      </h2>
      <p className="text-sm text-muted">{t('ledger.drafts.intro')}</p>
      <ul>
        {shown.map((tx) => {
          const description = tx.description || t('ledger.drafts.noStore');
          return (
            <li key={tx.id} className="rowi">
              <div className="grid min-w-[160px] flex-1 gap-0.5">
                <b>
                  <bdi>{description}</bdi>
                </b>
                <span className="text-sm text-muted">
                  {formatDay(tx.date, locale)} ·{' '}
                  <bdi>{accountName(tx.accountId)}</bdi>
                </span>
              </div>
              <span className="num font-bold">
                {formatAmount(tx.amount, locale, tx.currency)}
              </span>
              <select
                className="input !w-auto"
                value={tx.categoryId ?? ''}
                aria-label={t('ledger.transactions.categoryFor', {
                  description,
                })}
                onChange={(e) => onCategorize(tx, e.target.value || null)}
              >
                <option value="">{t('ledger.categories.uncategorized')}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-sm"
                aria-label={t('ledger.drafts.confirmNamed', { description })}
                disabled={loading}
                onClick={() => confirm(tx.id, description)}
              >
                {t('ledger.drafts.confirm')}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                aria-label={t('ledger.drafts.deleteNamed', { description })}
                onClick={() => onDelete({ ...tx, description })}
              >
                {t('common.action.delete')}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-muted">{t('ledger.drafts.confirmHint')}</p>
      {list.length > shown.length ? (
        <div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setAll(true)}
          >
            {t('ledger.drafts.showAll', { count: list.length - shown.length })}
          </button>
        </div>
      ) : null}
    </section>
  );
}
