import {
  billsRange,
  coversCharges,
  dueDates,
  findRecurring,
  matchPayments,
  shiftDays,
  type BillFields,
  type OccurrenceStatus,
} from '@hl/bills';
import { categoryId, CHECKING, dayOf } from './seed.js';
import {
  drop,
  fail,
  find,
  input,
  typed,
  typedAll,
  type DemoState,
  type Operations,
} from './state.js';

type Bill = BillFields & { id: string };
interface Occurrence {
  id: string;
  billId: string;
  dueDate: string;
  closedAs: 'paid' | 'skipped' | null;
  transactionId: string | null;
  rejected: string[];
}

export function billOperations(s: DemoState): Operations {
  const today = dayOf(s.now);
  const { from, to } = billsRange(today);
  const bills: Bill[] = [];
  let occurrences: Occurrence[] = [];
  s.onWipe.push(() => {
    bills.length = 0;
    occurrences = [];
  });

  const plan = (bill: Bill) => {
    const month = (d: string) => d.slice(0, 7);
    const has = occurrences
      .filter((o) => o.billId === bill.id)
      .map((o) => month(o.dueDate));
    for (const dueDate of dueDates(bill, from, to))
      if (!has.includes(month(dueDate)))
        occurrences.push({
          id: s.nextId('occurrence'),
          billId: bill.id,
          dueDate,
          closedAs: null,
          transactionId: null,
          rejected: [],
        });
    occurrences.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  };
  const add = (fields: BillFields) => {
    const bill = { ...fields, id: s.nextId('bill') };
    bills.push(bill);
    plan(bill);
    return bill;
  };
  const seed = (over: Partial<BillFields> & Pick<BillFields, 'name'>) =>
    add({
      accountId: CHECKING,
      categoryId: categoryId('utilities'),
      expectedAmount: 100,
      isEstimate: false,
      everyMonths: 1,
      dayOfMonth: Number((over.startsOn ?? today).slice(8)),
      startsOn: today,
      endsOn: null,
      matchPattern: null,
      ...over,
    });
  seed({
    name: 'Rent',
    expectedAmount: 5200,
    categoryId: categoryId('housing'),
    startsOn: '2024-01-01',
    matchPattern: 'Demo Rentals',
  });
  seed({
    name: 'Electricity',
    expectedAmount: 730,
    isEstimate: true,
    startsOn: '2024-01-20',
    matchPattern: 'Power Co',
  });
  seed({
    name: 'Water',
    expectedAmount: 185,
    everyMonths: 2,
    startsOn: shiftDays(today, -4), // nobody paid it: overdue
  });
  seed({
    name: 'Car insurance',
    expectedAmount: 2400,
    everyMonths: 12,
    categoryId: categoryId('transport'),
    startsOn: shiftDays(today, 12),
  });

  /** A payment that was deleted makes its bill due again, as the database does. */
  const refresh = () => {
    const rows = new Set(s.transactions.map((t) => t.id));
    for (const o of occurrences)
      if (o.transactionId && !rows.has(o.transactionId)) o.transactionId = null;
    const taken = new Set(occurrences.map((o) => o.transactionId));
    const due = occurrences.filter((o) => !o.transactionId && !o.closedAs);
    for (const m of matchPayments(
      due.map((o) => ({ ...o, bill: find(bills, o.billId) })),
      s.transactions.filter((t) => !taken.has(t.id)),
    ))
      find(occurrences, m.occurrenceId).transactionId = m.transactionId;
  };
  const view = ({
    id,
    dueDate,
    billId,
    transactionId,
    closedAs,
  }: Occurrence) => {
    const status: OccurrenceStatus = transactionId
      ? 'paid'
      : (closedAs ?? 'due');
    const bill = typed('Bill', find(bills, billId));
    return typed('BillOccurrence', {
      id,
      dueDate,
      transactionId,
      status,
      bill,
    });
  };
  const changed = () =>
    queueMicrotask(() => s.emit('BillsChanged', { changed: true }));
  const settle = (id: unknown, patch: Partial<Occurrence>) => {
    const o = Object.assign(find(occurrences, id), patch);
    changed();
    return view(o);
  };

  return {
    Bills: () => ({ bills: typedAll('Bill', bills) }),
    BillOccurrences: (v) => {
      refresh();
      return {
        billOccurrences: occurrences
          .filter(
            (o) =>
              o.dueDate >= String(v['from']) && o.dueDate <= String(v['to']),
          )
          .map(view),
      };
    },
    BillCandidates: (v) => {
      const o = find(occurrences, v['occurrenceId']);
      const { expectedAmount } = find(bills, o.billId);
      const taken = occurrences.map((x) => x.transactionId);
      const off = (t: { amount: number }) =>
        Math.abs(-t.amount - expectedAmount);
      return {
        billCandidates: typedAll(
          'Transaction',
          s.transactions
            .filter(
              (t) =>
                t.amount < 0 &&
                !taken.includes(t.id) &&
                t.date >= shiftDays(o.dueDate, -31) &&
                t.date <= shiftDays(o.dueDate, 31),
            )
            .sort((a, b) => off(a) - off(b))
            .slice(0, 10),
        ),
      };
    },
    BillSuggestions: () => ({
      billSuggestions: findRecurring(
        s.transactions.filter((t) => t.kind === 'regular' && t.amount < 0),
        today,
      )
        .filter(
          (f) =>
            !s.dismissed.has(f.key) && !bills.some((b) => coversCharges(b, f)),
        )
        .map((f) => typed('BillSuggestion', { ...f, id: f.key })),
    }),
    CreateBill: (v) => {
      const bill = add(input(v) as unknown as BillFields);
      changed();
      return { createBill: typed('Bill', bill) };
    },
    UpdateBill: (v) => {
      const bill = Object.assign(find(bills, v['id']), input(v));
      occurrences = occurrences.filter(
        (o) => o.billId !== bill.id || o.transactionId || o.closedAs,
      );
      plan(bill);
      changed();
      return { updateBill: typed('Bill', bill) };
    },
    DeleteBill: (v) => {
      occurrences = occurrences.filter((o) => o.billId !== v['id']);
      changed();
      return { deleteBill: drop(bills, v['id']) };
    },
    MatchBill: (v) => {
      const transactionId = (v['transactionId'] as string | null) ?? null;
      const { id } = find(occurrences, v['occurrenceId']);
      if (
        transactionId &&
        occurrences.some(
          (o) => o.id !== id && o.transactionId === transactionId,
        )
      )
        throw fail('TRANSACTION_ALREADY_MATCHED');
      return {
        matchBill: settle(id, {
          transactionId,
          closedAs: transactionId ? null : 'paid',
        }),
      };
    },
    SkipBill: (v) => ({
      skipBill: settle(v['occurrenceId'], {
        transactionId: null,
        closedAs: 'skipped',
      }),
    }),
    ReopenBill: (v) => {
      const { transactionId, rejected } = find(occurrences, v['occurrenceId']);
      return {
        reopenBill: settle(v['occurrenceId'], {
          transactionId: null,
          closedAs: null,
          rejected: transactionId ? [...rejected, transactionId] : rejected,
        }),
      };
    },
    DismissBillSuggestion: (v) => {
      s.dismissed.add(String(v['id']));
      return { dismissBillSuggestion: true };
    },
  };
}
