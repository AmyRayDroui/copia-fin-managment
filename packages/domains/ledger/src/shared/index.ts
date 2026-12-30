import type { Money } from '@hl/money';

export const categoryKinds = ['income', 'expense'] as const;
export type CategoryKind = (typeof categoryKinds)[number];

/** A transfer moves money between the household's own accounts: it is neither income nor expense. */
export const transactionKinds = ['regular', 'transfer'] as const;
export type TransactionKind = (typeof transactionKinds)[number];

/**
 * Only a manual row can be edited in full or deleted; an imported one belongs to its import. A
 * draft comes from a connected app and is in no total, balance or list of transactions: it waits
 * until a person confirms it or the bank's own row arrives.
 */
export type TransactionOrigin = 'import' | 'manual' | 'draft';

/** How far a draft and its bank row may be apart. */
export const DRAFT_DAYS = 5;

/** Routing key published (with `{ householdId, count }`) whenever a household's transactions change. */
export const TRANSACTIONS_CHANGED = 'ledger.transactions.changed';

/** What people type in by hand is mostly cash, so that account comes first when there is one. */
export const manualAccount = <T extends { type: string }>(
  accounts: readonly T[],
): T | undefined => accounts.find((a) => a.type === 'cash') ?? accounts[0];

/** System categories: created per household on first use; their names are translated client-side by `systemKey`. */
export const SYSTEM_CATEGORIES: readonly {
  systemKey: string;
  kind: CategoryKind;
  color: string;
}[] = [
  { systemKey: 'salary', kind: 'income', color: '#16a34a' },
  { systemKey: 'other_income', kind: 'income', color: '#65a30d' },
  { systemKey: 'groceries', kind: 'expense', color: '#f59e0b' },
  { systemKey: 'dining', kind: 'expense', color: '#ef4444' },
  { systemKey: 'transport', kind: 'expense', color: '#3b82f6' },
  { systemKey: 'housing', kind: 'expense', color: '#8b5cf6' },
  { systemKey: 'utilities', kind: 'expense', color: '#06b6d4' },
  { systemKey: 'health', kind: 'expense', color: '#ec4899' },
  { systemKey: 'entertainment', kind: 'expense', color: '#f97316' },
  { systemKey: 'shopping', kind: 'expense', color: '#14b8a6' },
  { systemKey: 'uncategorized', kind: 'expense', color: '#6b7280' },
];

/** Sum and row count of one category over a date range. `null` = uncategorized; uncategorized inflows and outflows are two separate totals. */
export interface CategoryTotal {
  categoryId: string | null;
  total: Money;
  count: number;
}
/** The same, for one month (`YYYY-MM`). */
export interface MonthCategoryTotal extends CategoryTotal {
  month: string;
}

/**
 * For comparing descriptions: strips bidi marks (common in Hebrew bank exports), composes, unifies
 * Hebrew quotes/maqaf and whitespace, and folds case (a no-op for Hebrew).
 */
export const normalizeText = (s: string): string =>
  s
    .replace(/[\u200e\u200f\u202a-\u202e]/g, '')
    .normalize('NFC')
    .replace(/[\u05f4\u201c\u201d]/g, '"') // gershayim / curly -> "
    .replace(/[\u05f3\u2018\u2019]/g, "'") // geresh / curly -> '
    .replace(/\u05be/g, '-') // maqaf -> hyphen
    .replace(/\s+/g, ' ') // includes NBSP
    .toLowerCase();
