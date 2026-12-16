export interface CategoryTotal {
  categoryId: string | null;
  kind: string;
  total: number;
}

export interface BudgetLine {
  categoryId: string;
  planned: number;
}

export interface Slice {
  /** Category id, `uncategorized`, or `other` for the merged tail. */
  key: string;
  categoryId: string | null;
  isOther: boolean;
  amount: number;
  /** Share of all spending shown, 0..1. */
  fraction: number;
  /** Budget for the month (summed for `other`); null when none is set. */
  planned: number | null;
  /** 0..5: index into the chart palette (--c0..--c5). */
  color: number;
}

/** The palette has 6 colours: five categories plus one "Other" slice. */
export const MAX_SLICES = 6;

/**
 * Chart slices from the month's per-category totals: spending categories only (net refunds can
 * make a total <= 0, which has no slice), largest first; past MAX_SLICES the tail merges into
 * "Other" so every slice keeps a distinct colour.
 */
export function buildSlices(
  byCategory: CategoryTotal[],
  budgets: BudgetLine[],
): Slice[] {
  const planned = new Map(budgets.map((b) => [b.categoryId, b.planned]));
  const spending = byCategory
    .filter((c) => c.kind === 'expense' && c.total > 0)
    .sort((a, b) => b.total - a.total);
  const total = spending.reduce((a, c) => a + c.total, 0);

  const single = (c: CategoryTotal, color: number): Slice => ({
    key: c.categoryId ?? 'uncategorized',
    categoryId: c.categoryId,
    isOther: false,
    amount: c.total,
    fraction: c.total / total,
    planned: c.categoryId === null ? null : (planned.get(c.categoryId) ?? null),
    color,
  });

  if (spending.length <= MAX_SLICES) return spending.map(single);

  const head = spending.slice(0, MAX_SLICES - 1);
  const tail = spending.slice(MAX_SLICES - 1);
  const tailPlanned = tail
    .map((c) => (c.categoryId === null ? undefined : planned.get(c.categoryId)))
    .filter((p): p is number => p !== undefined);
  const amount = tail.reduce((a, c) => a + c.total, 0);
  return [
    ...head.map(single),
    {
      key: 'other',
      categoryId: null,
      isOther: true,
      amount,
      fraction: amount / total,
      planned:
        tailPlanned.length > 0 ? tailPlanned.reduce((a, b) => a + b, 0) : null,
      color: MAX_SLICES - 1,
    },
  ];
}
