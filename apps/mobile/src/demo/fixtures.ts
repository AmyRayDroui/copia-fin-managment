// FAKE data only (SPEC §13): the same shape the API seed produces, generated deterministically
// from the month so every month differs but a reload looks the same. Never real figures.
import type {
  BudgetsQuery,
  CategoriesQuery,
  MeQuery,
  MonthSummaryQuery,
  MyHouseholdsQuery,
} from '@hl/graphql';
import { shiftMonth } from '@hl/budgeting';

type Category = CategoriesQuery['categories'][number];

const EXPENSE = [
  ['housing', 5200, 5200],
  ['groceries', 3000, 3200],
  ['transport', 1200, 1100],
  ['dining', 1400, 1500],
  ['entertainment', 1200, 1300],
  ['health', 800, 500],
  ['utilities', 900, 850],
  ['shopping', 700, 900],
] as const; // [systemKey, monthly budget, typical spend]

const INCOME = [
  ['salary', 18400],
  ['other_income', 600],
] as const;

export const DEMO_CATEGORIES: Category[] = [
  ...EXPENSE.map(([key]) => key),
  ...INCOME.map(([key]) => key),
].map((systemKey, i) => ({
  id: `demo-cat-${systemKey}`,
  name: null,
  systemKey,
  kind: i < EXPENSE.length ? 'expense' : 'income',
  color: '#888888',
  parentId: null,
}));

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

const monthSeed = (month: string) => Number(month.replace('-', ''));
const cents = (n: number) => Math.round(n * 100) / 100;

function totals(month: string) {
  const rand = seeded(monthSeed(month));
  const expense = EXPENSE.map(([key, , typical]) => ({
    categoryId: `demo-cat-${key}`,
    kind: 'expense',
    total: cents(typical * (0.7 + rand() * 0.6)),
    count: 3 + Math.floor(rand() * 9),
  }));
  const income = INCOME.map(([key, typical]) => ({
    categoryId: `demo-cat-${key}`,
    kind: 'income',
    total: cents(typical * (0.95 + rand() * 0.1)),
    count: 1,
  }));
  return { expense, income };
}

const sum = (rows: { total: number }[]) =>
  cents(rows.reduce((a, r) => a + r.total, 0));

function monthTotals(month: string) {
  const { expense, income } = totals(month);
  const e = sum(expense);
  const i = sum(income);
  return { month, income: i, expense: e, net: cents(i - e) };
}

export function demoMonthSummary(month: string): MonthSummaryQuery {
  const { expense, income } = totals(month);
  return {
    monthSummary: {
      ...monthTotals(month),
      byCategory: [...expense, ...income],
      trend: Array.from({ length: 6 }, (_, i) =>
        monthTotals(shiftMonth(month, i - 5)),
      ),
    },
  };
}

export function demoBudgets(month: string): BudgetsQuery {
  const { expense } = totals(month);
  return {
    budgets: EXPENSE.map(([key, planned], i) => {
      const actual = expense[i]!.total;
      return {
        categoryId: `demo-cat-${key}`,
        month,
        planned,
        actual,
        remaining: cents(planned - actual),
      };
    }),
  };
}

/** One household, so the switcher stays hidden (it only shows with a choice to make). */
export const demoHouseholds = (): MyHouseholdsQuery => {
  const { me } = demoMe();
  const household = {
    id: 'demo-household',
    members: [
      {
        id: 'demo-member-1',
        userId: me.id,
        role: 'owner',
        displayName: me.displayName,
      },
    ],
  };
  return { household, me, myHouseholds: [household] };
};

export const demoMe = (locale = 'en'): MeQuery => ({
  me: { id: 'demo-user', locale, displayName: 'Dana' },
});
