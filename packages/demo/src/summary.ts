// Totals are worked out from the demo's own rows, so whatever someone changes shows up in them.
import { inKindDirection, monthRange, shiftMonth } from '@hl/budgeting';
import { round2, sum } from '@hl/money';
import {
  input,
  typed,
  typedAll,
  type DemoState,
  type Operations,
} from './state.js';

type Kind = 'income' | 'expense';

function rowsOf(s: DemoState, month: string) {
  const { from, to } = monthRange(month);
  return s.transactions.filter((t) => t.date >= from && t.date <= to);
}

/** Like the API: net per category; uncategorized money in and out stay apart; no transfers. */
export function byCategory(s: DemoState, month: string) {
  const groups = new Map<
    string,
    { categoryId: string | null; kind: Kind; amounts: number[] }
  >();
  for (const t of rowsOf(s, month)) {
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

export function monthTotals(s: DemoState, month: string) {
  const rows = byCategory(s, month);
  const of = (kind: Kind) =>
    sum(rows.filter((r) => r.kind === kind).map((r) => r.total));
  const income = of('income');
  const expense = of('expense');
  return { month, income, expense, net: round2(income - expense) };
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
