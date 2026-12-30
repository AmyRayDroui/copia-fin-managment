'use client';

import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import {
  BillCandidatesDocument,
  MatchBillDocument,
  type OccurrenceRowFragment,
} from '@hl/bills/client';
import type { Locale } from '@hl/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { Dialog } from '../../../components/dialog';
import { formatAmount, formatDay } from '../../../lib/format';
import { onBillsChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';

/** Which transaction paid it, or none of them. */
export function PayDialog({
  occurrence,
  onClose,
}: {
  occurrence: OccurrenceRowFragment;
  onClose: () => void;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const errorText = useErrorText();
  const client = useApolloClient();
  const candidates = useQuery(BillCandidatesDocument, {
    variables: { occurrenceId: occurrence.id },
    fetchPolicy: 'network-only', // the ledger may have moved on
  });
  const [match, matching] = useMutation(MatchBillDocument);
  const rows = candidates.data?.billCandidates ?? [];
  const error = matching.error ?? candidates.error;

  const pay = (transactionId: string | null) =>
    void match({
      variables: { occurrenceId: occurrence.id, transactionId },
    }).then(
      () => {
        onBillsChanged(client);
        onClose();
      },
      () => undefined, // shown below
    );

  return (
    <Dialog title={t('bills.pay.title')} onClose={onClose}>
      <p>{t('bills.pay.intro', { name: occurrence.bill.name })}</p>
      {candidates.loading ? (
        <div className="skeleton h-24" aria-busy="true" />
      ) : rows.length === 0 ? (
        <p className="text-muted">{t('bills.pay.none')}</p>
      ) : (
        <ul>
          {rows.map((r) => (
            <li key={r.id} className="border-t border-line first:border-t-0">
              <button
                type="button"
                className="flex w-full flex-wrap items-center gap-2.5 rounded-xl px-2 py-3 text-start hover:bg-soft"
                disabled={matching.loading}
                onClick={() => pay(r.id)}
              >
                <span className="grid min-w-[140px] flex-1 gap-0.5">
                  <b>
                    <bdi>{r.description}</bdi>
                  </b>
                  <span className="text-sm text-muted">
                    {formatDay(r.date, locale)}
                  </span>
                </span>
                <span className="num font-bold">
                  {formatAmount(-r.amount, locale, r.currency)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {error ? (
        <p role="alert" className="font-bold text-exp">
          {errorText(error)}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2.5">
        <button type="button" className="btn" onClick={onClose}>
          {t('common.action.cancel')}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={matching.loading}
          onClick={() => pay(null)}
        >
          {t('bills.pay.other')}
        </button>
      </div>
    </Dialog>
  );
}
