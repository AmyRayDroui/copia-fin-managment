'use client';

import { useQuery } from '@apollo/client/react';
import { billsRange, groupOccurrences, shiftDays } from '@hl/bills';
import { BillOccurrencesDocument } from '@hl/bills/client';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { cn } from '../../../lib/cn';
import { today } from '../../../lib/format';
import { useBillText } from '../lib/use-bill-text';

const SOON_DAYS = 30;
const SHOWN = 4;

/** Dashboard card: overdue bills, then the ones of the next 30 days. Nothing when there are none. */
export function NextBills() {
  const t = useTranslations();
  const now = today(new Date());
  const text = useBillText(now);
  const { data } = useQuery(BillOccurrencesDocument, {
    variables: billsRange(now),
  });
  const { overdue, upcoming } = groupOccurrences(
    data?.billOccurrences ?? [],
    now,
  );
  const limit = shiftDays(now, SOON_DAYS);
  const soon = [...overdue, ...upcoming.filter((o) => o.dueDate <= limit)];
  if (soon.length === 0) return null;
  const rest = soon.length - SHOWN;
  return (
    <section className="card grid gap-2" aria-labelledby="next-bills">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h2 id="next-bills" className="text-lg font-extrabold">
          {t('bills.next.title')}
        </h2>
        <Link className="font-bold underline" href="/bills">
          {t('bills.next.all')}
        </Link>
      </div>
      <ul>
        {soon.slice(0, SHOWN).map((o) => (
          <li key={o.id} className="rowi">
            <div className="grid min-w-[140px] flex-1 gap-0.5">
              <b>
                <bdi>{o.bill.name}</bdi>
              </b>
              <span
                className={cn(
                  'text-sm',
                  o.dueDate < now ? 'text-exp' : 'text-muted',
                )}
              >
                {text.due(o)}
              </span>
            </div>
            <span className="num font-bold">{text.amount(o.bill)}</span>
          </li>
        ))}
      </ul>
      {rest > 0 ? (
        <p className="text-sm text-muted">
          {t('bills.next.more', { count: rest })}
        </p>
      ) : null}
    </section>
  );
}
