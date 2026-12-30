// FAKE data only (SPEC §13): generated deterministically from the month, so every month differs but
// a reload looks the same. Never real figures.
import { shiftDays } from '@hl/bills';
import { shiftMonth } from '@hl/budgeting';
import type { CategoriesQuery, TransactionRowFragment } from '@hl/graphql';
import { round2, sum } from '@hl/money';

export type Tx = TransactionRowFragment;
type Category = CategoriesQuery['categories'][number];

/** Enough history for the oldest month on the dashboard to have a full trend. */
export const DEMO_MONTHS = 18;
/** Two months ago. */
const UNMARKED_MONTH = DEMO_MONTHS - 3;
export const CHECKING = 'demo-acc-checking';
export const CARD = 'demo-acc-card';

/** On its own day every month, and only once that day has come. */
const FIXED = [
  {
    key: 'housing',
    typical: 5200,
    spread: 0,
    day: 1,
    from: 'Demo Rentals',
  },
  { key: 'utilities', typical: 120, spread: 0, day: 5, from: 'Phone Demo' },
  {
    key: 'utilities',
    typical: 730,
    spread: 0.08,
    day: 20,
    from: 'Power Co Demo',
  },
] as const;

interface Spending {
  key: string;
  budget: number;
  typical: number;
  /** Most rows a month; 0 = see FIXED. */
  rows: number;
  account: string;
  from: readonly string[];
}

const EXPENSE: readonly Spending[] = [
  {
    key: 'housing',
    budget: 5200,
    typical: 0,
    rows: 0,
    account: CHECKING,
    from: [],
  },
  {
    key: 'groceries',
    budget: 3000,
    typical: 3200,
    rows: 7,
    account: CARD,
    from: ['Demo Market', 'שופרסל דמו'],
  },
  {
    key: 'transport',
    budget: 1200,
    typical: 1100,
    rows: 4,
    account: CARD,
    from: ['Fuel Station Demo'],
  },
  {
    key: 'dining',
    budget: 1400,
    typical: 1500,
    rows: 6,
    account: CARD,
    from: ['Demo Cafe', 'קפה דמו'],
  },
  {
    key: 'entertainment',
    budget: 1200,
    typical: 1300,
    rows: 3,
    account: CARD,
    from: ['Streaming Demo'],
  },
  {
    key: 'health',
    budget: 800,
    typical: 500,
    rows: 2,
    account: CARD,
    from: ['Demo Pharmacy'],
  },
  {
    key: 'utilities',
    budget: 900,
    typical: 0,
    rows: 0,
    account: CHECKING,
    from: [],
  },
  {
    key: 'shopping',
    budget: 700,
    typical: 900,
    rows: 3,
    account: CARD,
    from: ['Fashion Demo'],
  },
];

const INCOME = [
  { key: 'salary', typical: 18400, from: 'Salary - Demo Ltd', day: 1 },
  { key: 'other_income', typical: 600, from: 'Side Gig Demo', day: 2 },
] as const;

export const categoryId = (key: string) => `demo-cat-${key}`;

/** Monthly plan per category, the same every month until someone edits it. */
export const DEMO_BUDGETS: ReadonlyMap<string, number> = new Map(
  EXPENSE.map((e) => [categoryId(e.key), e.budget]),
);

export const demoCategories = (): Category[] =>
  [...EXPENSE, ...INCOME].map(({ key }, i) => ({
    id: categoryId(key),
    name: null,
    systemKey: key,
    kind: i < EXPENSE.length ? 'expense' : 'income',
    color: '#888888',
    parentId: null,
  }));

/** Both start the day before the first row, so their balances cover the whole history. */
export function seedAccounts(now: Date) {
  const openingDate = shiftDays(
    `${shiftMonth(monthOf(now), 1 - DEMO_MONTHS)}-01`,
    -1,
  );
  return [
    {
      id: CHECKING,
      name: 'Demo Checking',
      type: 'bank',
      currency: 'ILS',
      importSource: null,
      openingBalance: 12_000,
      openingDate,
    },
    {
      id: CARD,
      name: 'Demo Credit Card',
      type: 'card',
      currency: 'ILS',
      importSource: 'max',
      openingBalance: 0,
      openingDate,
    },
  ];
}

/** Small deterministic PRNG (mulberry32), floats in [0, 1). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n: number) => String(n).padStart(2, '0');

export const monthOf = (now: Date) =>
  `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
export const dayOf = (now: Date) => `${monthOf(now)}-${pad(now.getDate())}`;

/** Every field of a transaction, so a row only has to say what is special about it. */
export const newTx = (
  over: Pick<Tx, 'id' | 'accountId' | 'date' | 'description' | 'amount'> &
    Partial<Tx>,
): Tx => ({
  merchant: null,
  note: null,
  currency: 'ILS',
  categoryId: null,
  importJobId: null,
  origin: 'import',
  kind: 'regular',
  counterpartAccountId: null,
  transferPairId: null,
  ...over,
});

/** What the connected app reported yesterday; no statement has it yet. */
export const seedDrafts = (now: Date): Tx[] => [
  newTx({
    id: 'demo-draft-1',
    accountId: CARD,
    date: dayOf(new Date(now.getTime() - 86_400_000)),
    description: 'Demo Market',
    amount: -184.9,
    origin: 'draft',
  }),
];

export const sortTxs = (rows: Tx[]) =>
  rows.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

export function seedTransactions(now: Date): Tx[] {
  const out: Tx[] = [];
  let cardBill = 0; // last month's card purchases, paid from the bank this month
  for (let i = 0; i < DEMO_MONTHS; i++) {
    const month = shiftMonth(monthOf(now), i + 1 - DEMO_MONTHS);
    // Nothing dated after today in the current month.
    const lastDay = i === DEMO_MONTHS - 1 ? now.getDate() : 28;
    const rand = seeded(Number(month.replace('-', '')));
    const day = (d: number) => `${month}-${pad(Math.min(d, lastDay))}`;
    let n = 0;
    const add = (row: Omit<Parameters<typeof newTx>[0], 'id'>) =>
      out.push(newTx({ id: `demo-tx-${month}-${pad(n++)}`, ...row }));

    for (const { key, typical, from, day: d } of INCOME)
      add({
        accountId: CHECKING,
        date: day(d),
        description: from,
        amount: round2(typical * (0.95 + rand() * 0.1)),
        categoryId: categoryId(key),
        origin: key === 'other_income' ? 'manual' : 'import',
      });
    if (cardBill)
      add({
        accountId: CHECKING,
        date: day(10),
        description: 'Card Payment Demo',
        amount: -cardBill,
        // One was never marked, so there is something to suggest.
        ...(i !== UNMARKED_MONTH && {
          kind: 'transfer',
          counterpartAccountId: CARD,
        }),
      });
    for (const { key, typical, spread, day: d, from } of FIXED) {
      const amount = round2(typical * (1 - spread + rand() * 2 * spread));
      if (d <= lastDay)
        add({
          accountId: CHECKING,
          date: day(d),
          description: from,
          amount: -amount,
          categoryId: categoryId(key),
        });
    }
    const purchases: number[] = [];
    for (const { key, typical, rows, account, from } of EXPENSE) {
      if (rows === 0) continue;
      let left = round2(typical * (0.7 + rand() * 0.6));
      const count = 1 + Math.floor(rand() * rows);
      for (let k = count; k > 0; k--) {
        const amount =
          k === 1 ? left : round2((left / k) * (0.6 + rand() * 0.8));
        left = round2(left - amount);
        if (account === CARD) purchases.push(amount);
        add({
          accountId: account,
          date: day(1 + Math.floor(rand() * 28)),
          description: from[Math.floor(rand() * from.length)]!,
          amount: -amount,
          categoryId: categoryId(key),
        });
      }
    }
    const mystery = round2(10 + rand() * 80);
    purchases.push(mystery);
    add({
      accountId: CARD,
      date: day(1 + Math.floor(rand() * 28)),
      description: 'Mystery Charge',
      amount: -mystery,
    });
    cardBill = sum(purchases);
  }
  return sortTxs(out);
}
