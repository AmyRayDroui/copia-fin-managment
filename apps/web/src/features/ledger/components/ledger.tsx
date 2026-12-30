'use client';

import { NetworkStatus } from '@apollo/client';
import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { AccountsDocument } from '@hl/accounts/client';
import { manualAccount } from '@hl/ledger';
import {
  BulkCategorizeDocument,
  CategoriesDocument,
  DeleteTransactionDocument,
  TransactionsDocument,
  UpdateTransactionDocument,
  type TransactionRowFragment,
} from '@hl/ledger/client';
import { useTranslations } from 'next-intl';
import { useCallback, useMemo, useState } from 'react';
import { ConfirmDialog } from '../../../components/dialog';
import { ErrorBox } from '../../../components/error-box';
import { useToast } from '../../../components/toaster';
import { onTransactionsChanged } from '../../../lib/live/handlers';
import { useDebounced } from '../../../lib/use-debounced';
import { useErrorText } from '../../../lib/use-error-text';
import { useNearEnd } from '../../../lib/use-near-end';
import { ExportButton } from '../../exports/components/export-button';
import { categoryLabel } from '../../insights/lib/labels';
import {
  EMPTY_FILTERS,
  hasFilters,
  invalidRange,
  toFilter,
  toVariables,
  type LedgerFilters,
} from '../lib/filters';
import {
  applyCategory,
  optimisticBulk,
  optimisticCategorize,
  type CategoryCache,
} from '../lib/optimistic';
import { prune, toggle, toggleAll, type Selection } from '../lib/selection';
import { Drafts } from './drafts';
import { FiltersBar } from './filters';
import { Suggestions } from './suggestions';
import { TransactionDialog } from './transaction-dialog';
import { TransactionForm } from './transaction-form';
import { TransactionTable } from './transaction-table';

const NONE = '__none__';

type Open =
  | { kind: 'add' }
  | { kind: 'details' | 'edit' | 'delete'; tx: TransactionRowFragment };

/** Transactions: filters, cursor-paginated table with infinite scroll, inline + bulk categorize. */
export function Ledger({
  initial = EMPTY_FILTERS,
}: {
  initial?: LedgerFilters;
}) {
  const t = useTranslations();
  const toast = useToast();
  const errorText = useErrorText();

  const [filters, setFilters] = useState(initial);
  const text = useDebounced(filters.text, 300);
  const applied = useMemo(() => ({ ...filters, text }), [filters, text]);
  const badRange = invalidRange(applied);
  const variables = useMemo(() => toVariables(applied), [applied]);

  const list = useQuery(TransactionsDocument, {
    variables,
    skip: badRange,
    notifyOnNetworkStatusChange: true,
  });
  const accounts = useQuery(AccountsDocument);
  const categories = useQuery(CategoriesDocument);

  // Keep the previous rows (dimmed, aria-busy) while a new filter loads.
  const data = badRange ? undefined : (list.data ?? list.previousData);
  const rows = useMemo(
    () => data?.transactions.edges.map((e) => e.node) ?? [],
    [data],
  );
  const pageInfo = data?.transactions.pageInfo;
  const fetchingMore = list.networkStatus === NetworkStatus.fetchMore;
  const refreshing = list.loading && !fetchingMore;

  const loadMore = useCallback(() => {
    if (pageInfo?.hasNextPage && !fetchingMore)
      void list.fetchMore({ variables: { after: pageInfo.endCursor } });
  }, [list, pageInfo, fetchingMore]);
  const sentinel = useNearEnd<HTMLDivElement>(
    loadMore,
    Boolean(pageInfo?.hasNextPage) && !fetchingMore,
    rows.length,
  );

  const categoryOptions = useMemo(
    () =>
      (categories.data?.categories ?? []).map((c) => ({
        id: c.id,
        label: categoryLabel(c, t),
      })),
    [categories.data, t],
  );
  const accountOptions = useMemo(
    () =>
      (accounts.data?.accounts ?? []).map((a) => ({ id: a.id, label: a.name })),
    [accounts.data],
  );
  const accountName = (id: string) =>
    accountOptions.find((a) => a.id === id)?.label ?? '';

  const [picked, setPicked] = useState<Selection>(new Set());
  const selected = useMemo(
    () =>
      prune(
        picked,
        rows.map((r) => r.id),
      ),
    [picked, rows],
  );
  const [bulkCategory, setBulkCategory] = useState('');
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);

  const [update] = useMutation(UpdateTransactionDocument);
  const [bulk, bulkState] = useMutation(BulkCategorizeDocument);
  const [remove, removing] = useMutation(DeleteTransactionDocument);
  const client = useApolloClient();
  const deleteRow = (tx: TransactionRowFragment) =>
    void remove({ variables: { id: tx.id } }).then(
      () => {
        onTransactionsChanged(client);
        close();
      },
      () => undefined, // a failure shows in the dialog
    );

  const categorize = (tx: TransactionRowFragment, categoryId: string | null) =>
    void update({
      variables: { id: tx.id, input: { categoryId } },
      optimisticResponse: optimisticCategorize(tx, categoryId),
    }).catch((error: unknown) => toast.push('error', errorText(error)));

  const applyBulk = () => {
    const ids = [...selected];
    const categoryId = bulkCategory === NONE ? null : bulkCategory;
    void bulk({
      variables: { ids, categoryId },
      optimisticResponse: optimisticBulk(ids),
      update: (cache) =>
        applyCategory(cache as unknown as CategoryCache, ids, categoryId),
    })
      .then(() => {
        setPicked(new Set());
        setBulkCategory('');
      })
      .catch((error: unknown) => toast.push('error', errorText(error)));
  };

  let body;
  if (list.error && !data) {
    body = (
      <ErrorBox
        message={errorText(list.error)}
        onRetry={() => void list.refetch()}
      />
    );
  } else if (!data) {
    body = (
      <div aria-busy="true" className="grid gap-2.5">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="skeleton h-12" />
        ))}
      </div>
    );
  } else if (rows.length === 0) {
    body = (
      <div className="card grid justify-items-start gap-3">
        <p>
          {hasFilters(filters)
            ? t('ledger.transactions.noMatch')
            : t('ledger.transactions.empty')}
        </p>
        {hasFilters(filters) ? (
          <button
            type="button"
            className="btn"
            onClick={() => setFilters(EMPTY_FILTERS)}
          >
            {t('ledger.filters.clear')}
          </button>
        ) : null}
      </div>
    );
  } else {
    body = (
      <>
        <TransactionTable
          rows={rows}
          selected={selected}
          accountName={accountName}
          categories={categoryOptions}
          busy={refreshing}
          onToggle={(id) => setPicked(toggle(selected, id))}
          onToggleAll={() =>
            setPicked(
              toggleAll(
                selected,
                rows.map((r) => r.id),
              ),
            )
          }
          onCategorize={categorize}
          onOpen={(tx) => setOpen({ kind: 'details', tx })}
        />
        <div ref={sentinel} className="grid justify-items-center gap-2 py-2">
          <p role="status" className="text-sm text-muted">
            {fetchingMore
              ? t('common.state.loading')
              : t('ledger.transactions.loaded', { count: rows.length })}
          </p>
          {pageInfo?.hasNextPage ? (
            <button
              type="button"
              className="btn"
              disabled={fetchingMore}
              onClick={loadMore}
            >
              {t('ledger.transactions.loadMore')}
            </button>
          ) : null}
          {list.error ? (
            <p role="alert" className="font-bold text-exp">
              {errorText(list.error)}
            </p>
          ) : null}
        </div>
      </>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold tracking-tight">
          {t('ledger.transactions.title')}
        </h1>
        {accountOptions.length ? (
          <div className="flex flex-wrap gap-2.5">
            <ExportButton
              kind="transactions"
              filter={toFilter(applied)}
              label={t(
                hasFilters(applied)
                  ? 'exports.downloadShown'
                  : 'exports.download',
              )}
              disabled={badRange || rows.length === 0}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setOpen({ kind: 'add' })}
            >
              {t('ledger.entry.add')}
            </button>
          </div>
        ) : null}
      </div>
      <Drafts
        accountName={accountName}
        categories={categoryOptions}
        onCategorize={categorize}
        onDelete={(tx) => setOpen({ kind: 'delete', tx })}
      />
      <Suggestions accountName={accountName} />
      <FiltersBar
        value={filters}
        onChange={setFilters}
        accounts={accountOptions}
        categories={categoryOptions}
      />
      {selected.size > 0 ? (
        <div className="bulk" role="region" aria-label={t('ledger.bulk.label')}>
          <b>{t('ledger.bulk.selected', { count: selected.size })}</b>
          <select
            className="input"
            value={bulkCategory}
            aria-label={t('ledger.bulk.category')}
            onChange={(e) => setBulkCategory(e.target.value)}
          >
            <option value="" disabled>
              {t('ledger.bulk.choose')}
            </option>
            <option value={NONE}>{t('ledger.categories.uncategorized')}</option>
            {categoryOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            disabled={bulkCategory === '' || bulkState.loading}
            onClick={applyBulk}
          >
            {t('ledger.bulk.apply')}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => setPicked(new Set())}
          >
            {t('ledger.bulk.clear')}
          </button>
        </div>
      ) : null}
      {body}
      {open?.kind === 'details' ? (
        <TransactionDialog
          tx={open.tx}
          accounts={accountOptions}
          onEdit={() => setOpen({ kind: 'edit', tx: open.tx })}
          onDelete={() => setOpen({ kind: 'delete', tx: open.tx })}
          onClose={close}
        />
      ) : null}
      {open?.kind === 'add' || open?.kind === 'edit' ? (
        <TransactionForm
          {...(open.kind === 'edit' && { tx: open.tx })}
          accounts={accountOptions}
          defaultAccount={
            manualAccount(accounts.data?.accounts ?? [])?.id ?? ''
          }
          categories={categoryOptions}
          onClose={close}
        />
      ) : null}
      {open?.kind === 'delete' ? (
        <ConfirmDialog
          title={t('ledger.entry.deleteTitle')}
          message={t('ledger.entry.deleteMessage', {
            description: open.tx.description,
          })}
          confirmLabel={t('common.action.delete')}
          busy={removing.loading}
          error={removing.error && errorText(removing.error)}
          onCancel={close}
          onConfirm={() => deleteRow(open.tx)}
        />
      ) : null}
    </div>
  );
}
