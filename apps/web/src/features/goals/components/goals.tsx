'use client';

import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { progress } from '@hl/goals';
import {
  DeleteGoalDocument,
  GoalsDocument,
  type GoalRowFragment,
} from '@hl/goals/client';
import type { Locale } from '@hl/i18n';
import { isDebt } from '@hl/networth';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog } from '../../../components/dialog';
import { formatDay, formatMoney, isolate } from '../../../lib/format';
import { onNetWorthChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';
import { ContributeDialog, GoalForm, type Option } from './goal-dialogs';

type Open =
  | { kind: 'form'; goal?: GoalRowFragment }
  | { kind: 'contribute' | 'delete'; id: string };

/** Amounts to reach: how far along, and what it takes a month. Part of the net worth page. */
export function Goals({
  accounts,
  holdings,
}: {
  accounts: readonly Option[];
  holdings: readonly (Option & { kind: string; closedOn?: string | null })[];
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const errorText = useErrorText();
  const client = useApolloClient();
  const { data, error, refetch } = useQuery(GoalsDocument, {
    fetchPolicy: 'cache-and-network',
  });
  const [remove, removing] = useMutation(DeleteGoalDocument);
  const [open, setOpen] = useState<Open>();
  const close = () => {
    setOpen(undefined);
    removing.reset();
  };
  const money = (v: number) => formatMoney(v, locale);
  const goals = data?.goals ?? [];
  const chosen =
    open && open.kind !== 'form' && goals.find((g) => g.id === open.id);

  const state = (g: GoalRowFragment) => {
    if (g.saved === null || g.saved === undefined) return t('goals.unknown');
    if (g.saved >= g.target) return t('goals.met');
    return [
      g.targetDate && t('goals.by', { date: formatDay(g.targetDate, locale) }),
      g.neededPerMonth &&
        t('goals.needed', { amount: money(g.neededPerMonth) }),
    ]
      .filter(Boolean)
      .join(' · ');
  };

  return (
    <section className="card grid gap-2" aria-label={t('goals.title')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-extrabold">{t('goals.title')}</h2>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => setOpen({ kind: 'form' })}
        >
          {t('goals.add')}
        </button>
      </div>
      {!data && error ? (
        <div className="grid justify-items-start gap-3" role="alert">
          <p>{errorText(error)}</p>
          <button type="button" className="btn" onClick={() => void refetch()}>
            {t('common.state.retry')}
          </button>
        </div>
      ) : !data ? (
        <div className="skeleton h-[120px]" aria-busy="true" />
      ) : goals.length === 0 ? (
        <p className="text-muted">{t('goals.empty')}</p>
      ) : (
        <ul>
          {goals.map((g) => {
            const follows = [...accounts, ...holdings].find(
              (x) => x.id === (g.linkedAccountId ?? g.linkedHoldingId),
            );
            const share = progress(g.target, g.saved ?? 0);
            return (
              <li key={g.id} className="rowi">
                <div className="grid min-w-[220px] flex-1 gap-1">
                  <div className="flex flex-wrap justify-between gap-2">
                    <b>
                      <bdi>{g.name}</bdi>
                    </b>
                    {g.saved === null || g.saved === undefined ? null : (
                      <span className="num text-sm font-bold">
                        {t('goals.of', {
                          saved: money(g.saved),
                          target: money(g.target),
                        })}
                      </span>
                    )}
                  </div>
                  <div className="mini" aria-hidden="true">
                    <div
                      style={{
                        width: `${share * 100}%`,
                        background: 'var(--accent)',
                      }}
                    />
                  </div>
                  <span className="text-sm text-muted">{state(g)}</span>
                  {follows ? (
                    <span className="text-sm text-muted">
                      {t('goals.follows', { name: isolate(follows.name) })}
                    </span>
                  ) : null}
                </div>
                <div className="flex gap-2">
                  {follows ? null : (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      aria-label={`${t('goals.contribute.add')}: ${g.name}`}
                      onClick={() => setOpen({ kind: 'contribute', id: g.id })}
                    >
                      {t('goals.contribute.add')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-label={t('common.action.editNamed', { name: g.name })}
                    onClick={() => setOpen({ kind: 'form', goal: g })}
                  >
                    {t('common.action.edit')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-label={t('common.action.deleteNamed', {
                      name: g.name,
                    })}
                    onClick={() => setOpen({ kind: 'delete', id: g.id })}
                  >
                    {t('common.action.delete')}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {open?.kind === 'form' ? (
        <GoalForm
          goal={open.goal}
          accounts={accounts}
          assets={holdings.filter((h) => !isDebt(h.kind) && !h.closedOn)}
          onClose={close}
        />
      ) : null}
      {open?.kind === 'contribute' && chosen ? (
        <ContributeDialog goal={chosen} onClose={close} />
      ) : null}
      {open?.kind === 'delete' && chosen ? (
        <ConfirmDialog
          title={t('goals.delete.title')}
          message={t('goals.delete.message', { name: chosen.name })}
          confirmLabel={t('common.action.delete')}
          busy={removing.loading}
          error={removing.error && errorText(removing.error)}
          onCancel={close}
          onConfirm={() =>
            void remove({ variables: { id: chosen.id } }).then(
              () => {
                onNetWorthChanged(client);
                close();
              },
              () => undefined, // shown in the dialog
            )
          }
        />
      ) : null}
    </section>
  );
}
