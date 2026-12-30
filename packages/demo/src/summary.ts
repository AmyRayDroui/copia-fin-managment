// Totals are worked out from the demo's own rows, so whatever someone changes shows up in them.
import { inKindDirection, monthRange, shiftMonth } from '@hl/budgeting';
import { round2, sum } from '@hl/money';
import { dayOf } from './seed.js';
import {
  input,
  typed,
  typedAll,
  type DemoState,
  type Operations,
} from './state.js';

type Kind = 'income' | 'expense';

/** `upTo` cuts a month short, to compare a year that is not over with the same part of another. */
function rowsOf(s: DemoState, month: string, upTo = '9999') {
  const { from, to } = monthRange(month);
  return s.transactions.filter(
    (t) => t.date >= from && t.date <= to && t.date <= upTo,
  );
}

/** Like the API: net per category; uncategorized money in and out stay apart; no transfers. */
export function byCategory(s: DemoState, month: string, upTo?: string) {
  const groups = new Map<
    string,
    { categoryId: string | null; kind: Kind; amounts: number[] }
  >();
  for (const t of rowsOf(s, month, upTo)) {
    if (t.kind === 'transfer') continue;
    const category = s.categories.find((c) => c.id === t.categoryId);
    const kind = (category?.['kind'] ??
      (t.amount > 0 ? 'income' : 'expense')) as Kind;
    const key = t.categoryId ?? kind;
    const group = groups.get(key) ?? {
      categoryId: t.categoryId,
      kind,
      amounts: [],
    };
    group.amounts.push(t.amount);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ categoryId, kind, amounts }) => ({
    categoryId,
    kind,
    total: inKindDirection(kind, sum(amounts)),
    count: amounts.length,
  }));
}

export function monthTotals(s: DemoState, month: string, upTo?: string) {
  const rows = byCategory(s, month, upTo);
  const of = (kind: Kind) =>
    sum(rows.filter((r) => r.kind === kind).map((r) => r.total));
  const income = of('income');
  const expense = of('expense');
  return { month, income, expense, net: round2(income - expense) };
}

const monthsOf = (year: number) =>
  Array.from({ length: 12 }, (_, i) => shiftMonth(`${year}-01`, i));

function yearTotals(s: DemoState, year: number, upTo?: string) {
  const months = monthsOf(year).map((m) => monthTotals(s, m, upTo));
  const income = sum(months.map((m) => m.income));
  const expense = sum(months.map((m) => m.expense));
  return { months, income, expense, net: round2(income - expense) };
}

function yearSummary(s: DemoState, year: number) {
  const today = dayOf(s.now);
  const sameDay = today.slice(5) === '02-29' ? '02-28' : today.slice(5);
  const previousTo = `${year - 1}-${today.startsWith(`${year}-`) ? sameDay : '12-31'}`;
  const { months, ...totals } = yearTotals(s, year);
  const { months: before, ...previous } = yearTotals(s, year - 1, previousTo);
  const found = before.some((m) => m.income !== 0 || m.expense !== 0);
  const rows = monthsOf(year).flatMap((m) => byCategory(s, m));
  const was = monthsOf(year - 1).flatMap((m) => byCategory(s, m, previousTo));
  const keyOf = (r: { kind: Kind; categoryId: string | null }) =>
    `${r.kind}|${r.categoryId}`;
  const keys = [...new Set([...rows, ...was].map(keyOf))];
  const categories = keys.map((key) => {
    const mine = rows.filter((r) => keyOf(r) === key);
    const theirs = was.filter((r) => keyOf(r) === key);
    const { categoryId, kind } = (mine[0] ?? theirs[0])!;
    return {
      categoryId,
      kind,
      total: sum(mine.map((r) => r.total)),
      count: sum(mine.map((r) => r.count)),
      previous: sum(theirs.map((r) => r.total)),
    };
  });
  return typed('YearSummary', {
    year,
    ...totals,
    months: typedAll('MonthTotals', months),
    byCategory: typedAll(
      'YearCategory',
      categories.sort((a, b) => b.total - a.total || b.previous - a.previous),
    ),
    transfersLeftOut: monthsOf(year)
      .flatMap((m) => rowsOf(s, m))
      .filter((t) => t.kind === 'transfer').length,
    previousTo,
    previous: found ? typed('Totals', previous) : null,
  });
}

function budgets(s: DemoState, month: string) {
  const actuals = new Map(
    byCategory(s, month).map((r) => [r.categoryId, r.total]),
  );
  return s.categories.flatMap(({ id: categoryId }) => {
    const planned =
      s.planned.get(`${month}|${categoryId}`) ??
      s.defaultBudgets.get(categoryId);
    if (planned === undefined) return [];
    const actual = actuals.get(categoryId) ?? 0;
    return [
      {
        categoryId,
        month,
        planned,
        actual,
        remaining: round2(planned - actual),
      },
    ];
  });
}

export const summaryOperations = (s: DemoState): Operations => ({
  MonthSummary: (v) => {
    const month = String(v['month']);
    return {
      monthSummary: typed('MonthSummary', {
        ...monthTotals(s, month),
        byCategory: typedAll('CategorySummary', byCategory(s, month)),
        transfersLeftOut: rowsOf(s, month).filter((t) => t.kind === 'transfer')
          .length,
        trend: Array.from({ length: 6 }, (_, i) =>
          typed('MonthTotals', monthTotals(s, shiftMonth(month, i - 5))),
        ),
      }),
    };
  },
  YearSummary: (v) => ({ yearSummary: yearSummary(s, Number(v['year'])) }),
  Budgets: (v) => ({
    budgets: typedAll('BudgetLine', budgets(s, String(v['month']))),
  }),
  SetBudget: (v) => {
    const { categoryId, month, planned } = input(v) as {
      categoryId: string;
      month: string;
      planned: number;
    };
    s.planned.set(`${month}|${categoryId}`, planned);
    return {
      setBudget: typed(
        'BudgetLine',
        budgets(s, month).find((b) => b.categoryId === categoryId)!,
      ),
    };
  },
});
