// DEV ONLY (README "Demo mode"): a tiny in-memory stand-in for the API behind the demo link, so the
// app can be tried with no backend and no keys. FAKE data only (SPEC §13). Operations the screens
// run: categories, month summary, budgets, the transactions list and re-categorizing one.
import { recentMonths } from '../lib/format';
import { DEMO_CATEGORIES, seeded } from './fixtures';

type Row = Record<string, unknown> & { id: string };
type Listener = (payload: Record<string, unknown>) => void;

export const SUBSCRIPTION_FIELDS: Record<string, string> = {
  TransactionsChanged: 'transactionsChanged',
  SummaryChanged: 'summaryChanged',
};

const MERCHANTS = [
  ['Demo Market', 'groceries', 80, 420],
  ['שופרסל דמו', 'groceries', 60, 380],
  ['Demo Cafe', 'dining', 18, 140],
  ['קפה דמו', 'dining', 15, 90],
  ['Fuel Station Demo', 'transport', 120, 320],
  ['Demo Pharmacy', 'health', 25, 210],
  ['Streaming Demo', 'entertainment', 30, 70],
  ['Power Co Demo', 'utilities', 180, 420],
  ['Fashion Demo', 'shopping', 90, 480],
  ['Mystery Charge', null, 10, 90],
] as const;

const cents = (n: number) => Math.round(n * 100) / 100;
const pad = (n: number) => String(n).padStart(2, '0');

function seedTransactions(now: Date): Row[] {
  const rows: Row[] = [];
  const months = recentMonths(now, 12);
  months.forEach((month, mi) => {
    const rand = seeded(mi + 7);
    // Nothing dated after today in the current month.
    const lastDay = mi === months.length - 1 ? Math.max(2, now.getDate()) : 28;
    for (let k = 0; k < 14; k++) {
      const [description, key, lo, hi] =
        MERCHANTS[Math.floor(rand() * MERCHANTS.length)]!;
      rows.push({
        id: `demo-tx-${month}-${pad(k)}`,
        accountId: k % 3 === 0 ? 'demo-acc-checking' : 'demo-acc-card',
        date: `${month}-${pad(2 + Math.floor(rand() * (lastDay - 1)))}`,
        description,
        merchant: null,
        note: null,
        amount: -cents(lo + rand() * (hi - lo)),
        currency: 'ILS',
        categoryId: key ? `demo-cat-${key}` : null,
        importJobId: null,
      });
    }
  });
  return rows.sort(
    (a, b) =>
      String(b['date']).localeCompare(String(a['date'])) ||
      b.id.localeCompare(a.id),
  );
}

export function createDemoBackend(now = new Date()) {
  const transactions = seedTransactions(now);
  const listeners = new Map<string, Set<Listener>>();
  const emit = (op: string, payload: Record<string, unknown>) =>
    listeners.get(op)?.forEach((l) => l({ ...payload }));
  const tx = (row: Row) => ({ __typename: 'Transaction', ...row });

  /** Answers an operation from the in-memory state; `undefined` = not one of these. */
  function resolve(
    op: string | undefined,
    v: Record<string, unknown>,
  ): Record<string, unknown> | undefined {
    switch (op) {
      case 'Transactions': {
        const filter = (v['filter'] ?? {}) as { from?: string; to?: string };
        const first = Number(v['first'] ?? 50);
        const all = transactions.filter(
          (r) =>
            (!filter.from || String(r['date']) >= filter.from) &&
            (!filter.to || String(r['date']) <= filter.to),
        );
        const start = v['after']
          ? all.findIndex((r) => r.id === v['after']) + 1
          : 0;
        const page = all.slice(start, start + first);
        return {
          transactions: {
            __typename: 'TransactionConnection',
            edges: page.map((node) => ({
              __typename: 'TransactionEdge',
              cursor: node.id,
              node: tx(node),
            })),
            pageInfo: {
              __typename: 'PageInfo',
              endCursor: page.at(-1)?.id ?? null,
              hasNextPage: start + first < all.length,
            },
          },
        };
      }
      case 'UpdateTransaction': {
        const row = transactions.find((r) => r.id === v['id']);
        if (!row) throw new Error(`Demo: unknown id ${String(v['id'])}`);
        const patch = v['input'] as Record<string, unknown>;
        if ('categoryId' in patch) row['categoryId'] = patch['categoryId'];
        // What the real API does: tell every subscribed client.
        queueMicrotask(() => {
          emit('TransactionsChanged', {
            __typename: 'TransactionsChanged',
            count: 1,
          });
          emit('SummaryChanged', {
            __typename: 'SummaryChanged',
            changed: true,
          });
        });
        return { updateTransaction: tx(row) };
      }
      case 'Categories':
        return { categories: DEMO_CATEGORIES };
      default:
        return undefined;
    }
  }

  function subscribe(op: string, listener: Listener) {
    const set = listeners.get(op) ?? listeners.set(op, new Set()).get(op)!;
    set.add(listener);
    return () => set.delete(listener);
  }

  return { resolve, subscribe };
}

export type DemoBackend = ReturnType<typeof createDemoBackend>;
