import { monthRange, shiftMonth } from '@hl/budgeting';
import { sum } from '@hl/money';
import { ledgerOperations } from './ledger.js';
import { CARD } from './seed.js';
import {
  fail,
  typed,
  typedAll,
  type DemoState,
  type Operations,
} from './state.js';

/** Bank rows that equal the card purchases of the calendar month before: enough for the demo. */
function list(s: DemoState) {
  return s.transactions
    .filter((t) => t.kind === 'regular' && t.accountId !== CARD && t.amount < 0)
    .flatMap((t) => {
      const { from, to } = monthRange(shiftMonth(t.date.slice(0, 7), -1));
      const charges = s.transactions.filter(
        (c) => c.accountId === CARD && c.date >= from && c.date <= to,
      );
      const id = `card:${t.id}:${CARD}`;
      if (s.dismissed.has(id) || charges.length < 2) return [];
      if (sum(charges.map((c) => c.amount)) !== t.amount) return [];
      return [
        {
          id,
          kind: 'card_settlement',
          transactions: typedAll('Transaction', [t]),
          counterpartAccountId: CARD,
          chargeCount: charges.length,
          chargesFrom: charges.at(-1)!.date,
          chargesTo: charges[0]!.date,
        },
      ];
    });
}

export function suggestionOperations(s: DemoState): Operations {
  const mark = ledgerOperations(s)['MarkTransfer']!;
  const known = (id: unknown) => {
    if (!list(s).some((x) => x.id === id)) throw fail('SUGGESTION_NOT_FOUND');
    return String(id);
  };
  return {
    Suggestions: () => ({
      suggestions: list(s).map((x) => typed('Suggestion', x)),
    }),
    AcceptSuggestion: (v) => {
      const [, id] = known(v['id']).split(':');
      mark({ id, counterpartAccountId: CARD });
      return { acceptSuggestion: true };
    },
    DismissSuggestion: (v) => {
      s.dismissed.add(known(v['id']));
      return { dismissSuggestion: true };
    },
  };
}
