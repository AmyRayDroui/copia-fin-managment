import { isMonth, monthRange } from '@hl/budgeting';
import { transactionKinds, type TransactionKind } from '@hl/ledger';
import type { TransactionsQueryVariables } from '@hl/ledger/client';

export interface LedgerFilters {
  /** `YYYY-MM-DD`, inclusive; empty = unbounded. */
  from: string;
  to: string;
  accountId: string;
  categoryId: string;
  kind: TransactionKind | '';
  text: string;
}

export const EMPTY_FILTERS: LedgerFilters = {
  from: '',
  to: '',
  accountId: '',
  categoryId: '',
  kind: '',
  text: '',
};

export const PAGE_SIZE = 50;

/** `/transactions?month=2026-12&kind=transfer` or `?year=2026`, as other pages link to it; anything else is ignored. */
export function fromSearch(
  params: Record<string, string | string[] | undefined>,
): LedgerFilters {
  const { month, year, kind } = params;
  return {
    ...EMPTY_FILTERS,
    ...(typeof year === 'string' && /^\d{4}$/.test(year)
      ? { from: `${year}-01-01`, to: `${year}-12-31` }
      : {}),
    ...(typeof month === 'string' && isMonth(month) ? monthRange(month) : {}),
    kind: transactionKinds.find((k) => k === kind) ?? '',
  };
}

export const hasFilters = (f: LedgerFilters) =>
  Object.values(f).some((v) => v.trim() !== '');

/** The date range is contradictory (from after to); the API would return nothing, so say so. */
export const invalidRange = (f: LedgerFilters) =>
  f.from !== '' && f.to !== '' && f.from > f.to;

/** UI state -> the query's `filter` (empty fields are left out; text is trimmed). */
export function toFilter(
  f: LedgerFilters,
): TransactionsQueryVariables['filter'] {
  const text = f.text.trim();
  const filter = {
    ...(f.from ? { from: f.from } : {}),
    ...(f.to ? { to: f.to } : {}),
    ...(f.accountId ? { accountId: f.accountId } : {}),
    ...(f.categoryId ? { categoryId: f.categoryId } : {}),
    ...(f.kind ? { kind: f.kind } : {}),
    ...(text ? { text } : {}),
  };
  return Object.keys(filter).length ? filter : undefined;
}

export function toVariables(
  f: LedgerFilters,
  after?: string | null,
): TransactionsQueryVariables {
  return {
    filter: toFilter(f),
    first: PAGE_SIZE,
    ...(after ? { after } : {}),
  };
}
