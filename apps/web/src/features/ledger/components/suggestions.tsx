'use client';

import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import type { Locale } from '@hl/i18n';
import {
  AcceptSuggestionDocument,
  DismissSuggestionDocument,
  SuggestionsDocument,
  type SuggestionsQuery,
} from '@hl/ledger/client';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useToast } from '../../../components/toaster';
import { formatAmount, formatDay, isolate } from '../../../lib/format';
import { onTransactionsChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';

type Suggestion = SuggestionsQuery['suggestions'][number];
const FIRST = 3;

/** Likely transfers, each waiting for a yes or a no. Nothing is shown when there are none. */
export function Suggestions({
  accountName,
}: {
  accountName: (id: string) => string;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const errorText = useErrorText();
  const toast = useToast();
  const client = useApolloClient();
  const { data } = useQuery(SuggestionsDocument);
  const [accept, accepting] = useMutation(AcceptSuggestionDocument);
  const [dismiss, dismissing] = useMutation(DismissSuggestionDocument);
  const [all, setAll] = useState(false);
  const list = data?.suggestions ?? [];
  if (list.length === 0) return null;
  const shown = all ? list : list.slice(0, FIRST);

  const day = (d: string) => formatDay(d, locale);
  const describe = (s: Suggestion) => {
    const [out, into] = s.transactions;
    if (!out) return '';
    const amount = formatAmount(-out.amount, locale, out.currency);
    const from = isolate(accountName(out.accountId));
    const to = isolate(accountName(s.counterpartAccountId));
    return into
      ? t('ledger.suggestions.pair', {
          amount,
          from,
          fromDate: day(out.date),
          to,
          toDate: day(into.date),
        })
      : t('ledger.suggestions.settlement', {
          amount,
          from,
          date: day(out.date),
          count: s.chargeCount ?? 0,
          to,
          start: day(s.chargesFrom ?? out.date),
          end: day(s.chargesTo ?? out.date),
        });
  };
  const answer = (run: typeof accept | typeof dismiss, id: string) =>
    void run({ variables: { id } }).then(
      () => onTransactionsChanged(client),
      (error: unknown) => {
        toast.push('error', errorText(error));
        onTransactionsChanged(client); // it may be out of date
      },
    );
  const busy = accepting.loading || dismissing.loading;

  return (
    <section className="card grid gap-3" aria-labelledby="suggestions">
      <h2 id="suggestions" className="text-lg font-extrabold">
        {t('ledger.suggestions.title')}
      </h2>
      <p className="text-sm text-muted">{t('ledger.suggestions.intro')}</p>
      <ul>
        {shown.map((s) => (
          <li key={s.id} className="rowi">
            <span id={s.id} className="min-w-[220px] flex-1">
              {describe(s)}
            </span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              aria-describedby={s.id}
              disabled={busy}
              onClick={() => answer(accept, s.id)}
            >
              {t('ledger.suggestions.yes')}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              aria-describedby={s.id}
              disabled={busy}
              onClick={() => answer(dismiss, s.id)}
            >
              {t('ledger.suggestions.no')}
            </button>
          </li>
        ))}
      </ul>
      {list.length > shown.length ? (
        <div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setAll(true)}
          >
            {t('ledger.suggestions.showAll', {
              count: list.length - shown.length,
            })}
          </button>
        </div>
      ) : null}
    </section>
  );
}
