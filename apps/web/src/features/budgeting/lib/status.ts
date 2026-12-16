export type BudgetStatus =
  | { kind: 'none' }
  | {
      kind: 'left' | 'over';
      /** Always positive: how much is left, or how far over. */
      amount: number;
      planned: number;
      /** Bar fill, 0..1 (capped when over budget). */
      progress: number;
    };

/** Planned vs. actual for one category; no (or zero) budget means no status. */
export function budgetStatus(
  planned: number | null,
  actual: number,
): BudgetStatus {
  if (planned === null || planned <= 0) return { kind: 'none' };
  const progress = Math.min(1, Math.max(0, actual / planned));
  return actual > planned
    ? { kind: 'over', amount: actual - planned, planned, progress }
    : { kind: 'left', amount: planned - actual, planned, progress };
}
