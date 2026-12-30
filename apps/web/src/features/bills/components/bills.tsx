'use client';

import { AccountsDocument } from '@hl/accounts/client';
import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { billsRange, groupOccurrences } from '@hl/bills';
import {
  BillOccurrencesDocument,
  BillsDocument,
  BillSuggestionsDocument,
  DeleteBillDocument,
  DismissBillSuggestionDocument,
  ReopenBillDocument,
  SkipBillDocument,
  type BillRowFragment,
  type BillSuggestionsQuery,
  type OccurrenceRowFragment,
} from '@hl/bills/client';
import { CategoriesDocument } from '@hl/ledger/client';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { ConfirmDialog } from '../../../components/dialog';
import { useToast } from '../../../components/toaster';
import { isolate, today } from '../../../lib/format';
import { onBillsChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';
import { categoryLabel } from '../../insights/lib/labels';
import { useBillText } from '../lib/use-bill-text';
import { BillForm } from './bill-form';
import { PayDialog } from './pay-dialog';

type Suggestion = BillSuggestionsQuery['billSuggestions'][number];
type Open =
  | { kind: 'form'; bill?: BillRowFragment; suggestion?: Suggestion }
  | { kind: 'pay'; occurrence: OccurrenceRowFragment }
  | { kind: 'delete'; bill: BillRowFragment };

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card grid gap-2" aria-label={title}>
      <h2 className="text-lg font-extrabold">{title}</h2>
      {children}
    </section>
  );
}

/** What is overdue, coming and paid; the bills themselves; and charges that look like bills. */
export function Bills() {
  const t = useTranslations();
  const errorText = useErrorText();
  const toast = useToast();
  const client = useApolloClient();
  const now = today(new Date());
  const text = useBillText(now);
  const bills = useQuery(BillsDocument);
  const occurrences = useQuery(BillOccurrencesDocument, {
    variables: billsRange(now),
  });
  const suggestions = useQuery(BillSuggestionsDocument);
  const accounts = useQuery(AccountsDocument);
  const categories = useQuery(CategoriesDocument);
  const [skip, skipping] = useMutation(SkipBillDocument);
  const [reopen, reopening] = useMutation(ReopenBillDocument);
  const [dismiss, dismissing] = useMutation(DismissBillSuggestionDocument);
  const [remove, removing] = useMutation(DeleteBillDocument);
  const [open, setOpen] = useState<Open>();
  const close = () => {
    setOpen(undefined);
    removing.reset();
  };
  const busy = skipping.loading || reopening.loading || dismissing.loading;

  const done = (work: Promise<unknown>) =>
    void work
      .catch((e: unknown) => toast.push('error', errorText(e)))
      .then(() => onBillsChanged(client));

  const failure = bills.error ?? occurrences.error;
  if (!bills.data || !occurrences.data)
    return (
      <div className="grid gap-5">
        <h1 className="text-2xl font-extrabold">{t('bills.page.title')}</h1>
        {failure ? (
          <div className="card grid justify-items-start gap-3" role="alert">
            <p>{errorText(failure)}</p>
            <button
              type="button"
              className="btn"
              onClick={() => {
                void bills.refetch();
                void occurrences.refetch();
              }}
            >
              {t('common.state.retry')}
            </button>
          </div>
        ) : (
          <div className="skeleton h-[420px]" aria-busy="true" />
        )}
      </div>
    );

  const { overdue, upcoming, settled } = groupOccurrences(
    occurrences.data.billOccurrences,
    now,
  );
  const offered = suggestions.data?.billSuggestions ?? [];

  /** A button whose name says which bill it is for. */
  const action = (
    o: OccurrenceRowFragment,
    key: 'pay' | 'skip' | 'undo',
    onClick: () => void,
  ) => (
    <button
      type="button"
      className={key === 'pay' ? 'btn btn-primary btn-sm' : 'btn btn-sm'}
      disabled={busy}
      aria-label={t('bills.action.for', {
        action: t(`bills.action.${key}`),
        name: o.bill.name,
        date: text.day(o.dueDate),
      })}
      onClick={onClick}
    >
      {t(`bills.action.${key}`)}
    </button>
  );
  const row = (o: OccurrenceRowFragment) => {
    const variables = { occurrenceId: o.id };
    return (
      <li key={o.id} className="rowi">
        <div className="grid min-w-[150px] flex-1 gap-0.5">
          <b>
            <bdi>{o.bill.name}</bdi>
          </b>
          <span className="text-sm text-muted">{text.due(o)}</span>
        </div>
        <span className="num font-bold">{text.amount(o.bill)}</span>
        {o.status === 'due' ? (
          <div className="flex gap-2">
            {action(o, 'pay', () => setOpen({ kind: 'pay', occurrence: o }))}
            {action(o, 'skip', () => done(skip({ variables })))}
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <span className={o.status === 'paid' ? 'pill pill-ok' : 'pill'}>
              {t(`bills.status.${o.status === 'paid' ? 'paid' : 'skipped'}`)}
            </span>
            {action(o, 'undo', () => done(reopen({ variables })))}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="grid grid-cols-1 gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold">{t('bills.page.title')}</h1>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => setOpen({ kind: 'form' })}
        >
          {t('bills.page.add')}
        </button>
      </div>

      {offered.length > 0 ? (
        <Group title={t('bills.suggestions.title')}>
          <p className="text-sm text-muted">{t('bills.suggestions.intro')}</p>
          <ul>
            {offered.map((s) => (
              <li key={s.id} className="rowi">
                <span id={`s-${s.id}`} className="min-w-[200px] flex-1">
                  {t('bills.suggestions.item', {
                    name: isolate(s.name),
                    amount: text.amount(s),
                    every: text.every(s.everyMonths),
                    count: s.count,
                  })}
                </span>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  aria-describedby={`s-${s.id}`}
                  onClick={() => setOpen({ kind: 'form', suggestion: s })}
                >
                  {t('bills.suggestions.add')}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-describedby={`s-${s.id}`}
                  disabled={busy}
                  onClick={() => done(dismiss({ variables: { id: s.id } }))}
                >
                  {t('bills.suggestions.no')}
                </button>
              </li>
            ))}
          </ul>
        </Group>
      ) : null}

      {bills.data.bills.length === 0 ? (
        <p className="card text-muted">{t('bills.page.empty')}</p>
      ) : (
        <>
          {overdue.length > 0 ? (
            <Group title={t('bills.page.overdue')}>
              <ul>{overdue.map(row)}</ul>
            </Group>
          ) : null}
          <Group title={t('bills.page.upcoming')}>
            {upcoming.length > 0 ? (
              <ul>{upcoming.map(row)}</ul>
            ) : (
              <p className="text-muted">{t('bills.page.noneUpcoming')}</p>
            )}
          </Group>
          {settled.length > 0 ? (
            <Group title={t('bills.page.settled')}>
              <ul>{settled.map(row)}</ul>
            </Group>
          ) : null}
          <Group title={t('bills.page.all')}>
            <ul>
              {bills.data.bills.map((b) => (
                <li key={b.id} className="rowi">
                  <div className="grid min-w-[150px] flex-1 gap-0.5">
                    <b>
                      <bdi>{b.name}</bdi>
                    </b>
                    <span className="text-sm text-muted">
                      {text.every(b.everyMonths)} · {text.amount(b)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-label={t('common.action.editNamed', { name: b.name })}
                    onClick={() => setOpen({ kind: 'form', bill: b })}
                  >
                    {t('common.action.edit')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-label={t('common.action.deleteNamed', {
                      name: b.name,
                    })}
                    onClick={() => setOpen({ kind: 'delete', bill: b })}
                  >
                    {t('common.action.delete')}
                  </button>
                </li>
              ))}
            </ul>
          </Group>
        </>
      )}

      {open?.kind === 'form' ? (
        <BillForm
          id={open.bill?.id}
          from={open.bill ?? open.suggestion}
          accounts={(accounts.data?.accounts ?? []).map((a) => ({
            id: a.id,
            label: a.name,
          }))}
          categories={(categories.data?.categories ?? [])
            .filter((c) => c.kind === 'expense')
            .map((c) => ({ id: c.id, label: categoryLabel(c, t) }))}
          onClose={close}
        />
      ) : null}
      {open?.kind === 'pay' ? (
        <PayDialog occurrence={open.occurrence} onClose={close} />
      ) : null}
      {open?.kind === 'delete' ? (
        <ConfirmDialog
          title={t('bills.deleteTitle')}
          message={t('bills.deleteMessage', { name: open.bill.name })}
          confirmLabel={t('common.action.delete')}
          busy={removing.loading}
          error={removing.error && errorText(removing.error)}
          onCancel={close}
          onConfirm={() =>
            void remove({ variables: { id: open.bill.id } }).then(
              () => {
                onBillsChanged(client);
                close();
              },
              () => undefined, // shown in the dialog
            )
          }
        />
      ) : null}
    </div>
  );
}
