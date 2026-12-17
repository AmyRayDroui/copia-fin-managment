import { monthRange } from '@hl/budgeting';
import type { TransactionsQueryVariables } from '@hl/ledger/client';

export const PAGE_SIZE = 50;

/** The transactions screen's filters: one month (or all of them) and a client-side uncategorized toggle. */
export interface LedgerFilters {
  /** `YYYY-MM`, or `null` for every month. */
  month: string | null;
  uncategorizedOnly: boolean;
}

export const EMPTY_FILTERS: LedgerFilters = {
  month: null,
  uncategorizedOnly: false,
};

export function toVariables(
  f: LedgerFilters,
  after?: string | null,
): TransactionsQueryVariables {
  return {
    filter: f.month ? monthRange(f.month) : undefined,
    first: PAGE_SIZE,
    ...(after ? { after } : {}),
  };
}

/**
 * The API has no "uncategorized" filter, so the toggle narrows the rows already loaded (more pages
 * keep loading as the list scrolls).
 */
export const visibleRows = <T extends { categoryId?: string | null }>(
  rows: readonly T[],
  f: LedgerFilters,
): T[] => (f.uncategorizedOnly ? rows.filter((r) => !r.categoryId) : [...rows]);
