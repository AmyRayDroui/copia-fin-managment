'use client';

import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { AccountsDocument, type AccountRowFragment } from '@hl/accounts/client';
import { shiftMonth } from '@hl/budgeting';
import type { Locale } from '@hl/i18n';
import {
  AccountBalancesDocument,
  type AccountBalancesQuery,
} from '@hl/ledger/client';
import { isDebt, monthEnd, monthsOld } from '@hl/networth';
import {
  CloseHoldingDocument,
  DeleteHoldingDocument,
  HoldingsDocument,
  NetWorthDocument,
  type HoldingRowFragment,
} from '@hl/networth/client';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { ConfirmDialog } from '../../../components/dialog';
import { useToast } from '../../../components/toaster';
import {
  currentMonth,
  formatAmount,
  formatDay,
  formatMoney,
  today,
} from '../../../lib/format';
import { onNetWorthChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';
import { Goals } from '../../goals/components/goals';
import { CheckDialog, OpeningDialog } from './balance-dialogs';
import { CloseForm, HoldingForm, ValueForm } from './holding-dialogs';
import { NetWorthChart } from './net-worth-chart';

type Balance = AccountBalancesQuery['accountBalances'][number];
type Open =
  | { kind: 'opening' | 'check'; account: AccountRowFragment }
  | { kind: 'new' }
  | {
      kind: 'edit' | 'value' | 'close' | 'delete';
      holding: HoldingRowFragment;
    };

/** Values older than this say so: a house is worth a look now and then. */
const OLD_AFTER_MONTHS = 6;
const MONTHS = 12;

function Group({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="card grid gap-2" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-extrabold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** What the household has and owes, how that moved, and what it saves for. */
export function NetWorth() {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const errorText = useErrorText();
  const toast = useToast();
  const client = useApolloClient();
  const month = currentMonth(new Date());
  const now = today(new Date());
  // Somebody else in the household may have changed these: always look again.
  const fetchPolicy = 'cache-and-network' as const;
  const history = useQuery(NetWorthDocument, {
    fetchPolicy,
    variables: { fromMonth: shiftMonth(month, 1 - MONTHS), toMonth: month },
  });
  const accounts = useQuery(AccountsDocument, { fetchPolicy });
  const balances = useQuery(AccountBalancesDocument, {
    fetchPolicy,
    variables: { on: monthEnd(month) }, // the same day as the newest point of the history
  });
  const holdings = useQuery(HoldingsDocument, { fetchPolicy });
  const [reopen, reopening] = useMutation(CloseHoldingDocument);
  const [remove, removing] = useMutation(DeleteHoldingDocument);
  const [open, setOpen] = useState<Open>();
  const close = () => {
    setOpen(undefined);
    removing.reset();
  };
  const all = [history, accounts, balances, holdings] as const;
  const day = (d: string) => formatDay(d, locale);

  if (!history.data || !accounts.data || !balances.data || !holdings.data) {
    const failure = all.map((q) => q.error).find(Boolean);
    return (
      <div className="grid gap-5">
        <h1 className="text-2xl font-extrabold">{t('networth.page.title')}</h1>
        {failure ? (
          <div className="card grid justify-items-start gap-3" role="alert">
            <p>{errorText(failure)}</p>
            <button
              type="button"
              className="btn"
              onClick={() => all.forEach((q) => void q.refetch())}
            >
              {t('common.state.retry')}
            </button>
          </div>
        ) : (
          <div className="skeleton h-[420px]" aria-busy="true" />
        )}
      </div>
    );
  }

  const points = history.data.netWorth;
  const latest = points.at(-1);
  const balanceOf = new Map<string, Balance>(
    balances.data.accountBalances.map((b) => [b.accountId, b]),
  );

  const accountRow = (a: AccountRowFragment) => {
    const { balance, lastCheck } = balanceOf.get(a.id) ?? {};
    const known = balance !== null && balance !== undefined;
    return (
      <li key={a.id} className="rowi">
        <div className="grid min-w-[150px] flex-1 gap-0.5">
          <b>
            <bdi>{a.name}</bdi>
          </b>
          <span className="text-sm text-muted">
            {a.openingDate
              ? t('networth.accounts.opening', {
                  amount: formatAmount(a.openingBalance ?? 0, locale),
                  date: day(a.openingDate),
                })
              : t('networth.accounts.none')}
          </span>
          {lastCheck ? (
            <span
              className={
                lastCheck.difference === 0
                  ? 'text-sm text-inc'
                  : 'text-sm text-exp'
              }
            >
              {t(
                lastCheck.difference === 0
                  ? 'networth.accounts.ok'
                  : 'networth.accounts.off',
                {
                  amount: formatAmount(lastCheck.difference, locale),
                  date: day(lastCheck.date),
                },
              )}
            </span>
          ) : null}
        </div>
        {known ? (
          <span className="num font-bold">{formatAmount(balance, locale)}</span>
        ) : null}
        <div className="flex gap-2">
          {known ? (
            <button
              type="button"
              className="btn btn-sm"
              aria-label={`${t('networth.accounts.check')}: ${a.name}`}
              onClick={() => setOpen({ kind: 'check', account: a })}
            >
              {t('networth.accounts.check')}
            </button>
          ) : null}
          <button
            type="button"
            className={a.openingDate ? 'btn btn-sm' : 'btn btn-primary btn-sm'}
            aria-label={`${t(a.openingDate ? 'networth.accounts.change' : 'networth.accounts.set')}: ${a.name}`}
            onClick={() => setOpen({ kind: 'opening', account: a })}
          >
            {a.openingDate
              ? t('common.action.edit')
              : t('networth.accounts.set')}
          </button>
        </div>
      </li>
    );
  };

  const holdingRow = (h: HoldingRowFragment) => {
    const [current] = h.valuations;
    const old = current ? monthsOld(current.date, now) : 0;
    const act = (
      kind: 'edit' | 'value' | 'close' | 'delete',
      label: string,
    ) => (
      <button
        type="button"
        className={kind === 'value' ? 'btn btn-primary btn-sm' : 'btn btn-sm'}
        aria-label={`${label}: ${h.name}`}
        onClick={() => setOpen({ kind, holding: h })}
      >
        {label}
      </button>
    );
    return (
      <li key={h.id} className="rowi">
        <div className="grid min-w-[150px] flex-1 gap-0.5">
          <b>
            <bdi>{h.name}</bdi>
          </b>
          <span className="text-sm text-muted">
            {t(`networth.kinds.${h.kind}`)}
            {h.closedOn
              ? ` · ${t('networth.holdings.closed', { date: day(h.closedOn) })}`
              : current
                ? ` · ${t('networth.holdings.asOf', { date: day(current.date) })}`
                : null}
          </span>
          {!h.closedOn && old >= OLD_AFTER_MONTHS ? (
            <span className="text-sm text-exp">
              {t('networth.holdings.old', { count: old })}
            </span>
          ) : null}
        </div>
        {current && !h.closedOn ? (
          <span className="num font-bold">
            {formatAmount(current.value, locale)}
          </span>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {h.closedOn ? (
            <button
              type="button"
              className="btn btn-sm"
              disabled={reopening.loading}
              aria-label={`${t('networth.holdings.reopen')}: ${h.name}`}
              onClick={() =>
                void reopen({ variables: { id: h.id } })
                  .catch((e: unknown) => toast.push('error', errorText(e)))
                  .then(() => onNetWorthChanged(client))
              }
            >
              {t('networth.holdings.reopen')}
            </button>
          ) : (
            <>
              {act('value', t('networth.holdings.value'))}
              {act('edit', t('common.action.edit'))}
              {act('close', t('networth.holdings.close'))}
            </>
          )}
          {act('delete', t('common.action.delete'))}
        </div>
      </li>
    );
  };
  const holdingGroup = (key: 'assets' | 'debts', debts: boolean) => {
    const rows = holdings.data!.holdings.filter(
      (h) => isDebt(h.kind) === debts,
    );
    return (
      <Group title={t(`networth.holdings.${key}`)}>
        {rows.length > 0 ? (
          <ul>{rows.map(holdingRow)}</ul>
        ) : (
          <p className="text-muted">{t('networth.holdings.none')}</p>
        )}
      </Group>
    );
  };

  return (
    <div className="grid grid-cols-1 gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold">{t('networth.page.title')}</h1>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => setOpen({ kind: 'new' })}
        >
          {t('networth.holdings.add')}
        </button>
      </div>

      {latest ? (
        <>
          <div className="kpis kpis-wide">
            {(
              [
                ['k-inc', 'assets'],
                ['k-exp', 'debts'],
                ['k-net', 'net'],
              ] as const
            ).map(([cls, key]) => (
              <div key={key} className={`kpi ${cls}`}>
                <span>{t(`networth.page.${key}`)}</span>
                <b className="num" data-testid={`nw-${key}`}>
                  {formatMoney(latest[key], locale)}
                </b>
              </div>
            ))}
          </div>
          <NetWorthChart points={points} />
        </>
      ) : (
        <p className="card text-muted">{t('networth.page.empty')}</p>
      )}

      <Group title={t('networth.accounts.title')}>
        {accounts.data.accounts.length > 0 ? (
          <ul>{accounts.data.accounts.map(accountRow)}</ul>
        ) : (
          <p className="text-muted">{t('accounts.empty')}</p>
        )}
      </Group>
      {holdingGroup('assets', false)}
      {holdingGroup('debts', true)}
      <Goals
        accounts={accounts.data.accounts}
        holdings={holdings.data.holdings}
      />
      <p className="text-sm text-muted">{t('networth.page.note')}</p>

      {open?.kind === 'opening' ? (
        <OpeningDialog account={open.account} onClose={close} />
      ) : null}
      {open?.kind === 'check' ? (
        <CheckDialog account={open.account} onClose={close} />
      ) : null}
      {open?.kind === 'new' ? <HoldingForm onClose={close} /> : null}
      {open?.kind === 'edit' ? (
        <HoldingForm holding={open.holding} onClose={close} />
      ) : null}
      {open?.kind === 'value' ? (
        <ValueForm holding={open.holding} onClose={close} />
      ) : null}
      {open?.kind === 'close' ? (
        <CloseForm holding={open.holding} onClose={close} />
      ) : null}
      {open?.kind === 'delete' ? (
        <ConfirmDialog
          title={t('networth.delete.title')}
          message={t('networth.delete.message', { name: open.holding.name })}
          confirmLabel={t('common.action.delete')}
          busy={removing.loading}
          error={removing.error && errorText(removing.error)}
          onCancel={close}
          onConfirm={() =>
            void remove({ variables: { id: open.holding.id } }).then(
              () => {
                onNetWorthChanged(client);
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
