import type { Money } from '@hl/money';
import type { CategoryKind, CategoryTotal } from '../shared/index.js';

export interface CategoryView {
  id: string;
  parentId: string | null;
  kind: CategoryKind;
  color: string;
  systemKey: string | null;
  name: string | null;
}
export interface TransactionView {
  id: string;
  accountId: string;
  /** `YYYY-MM-DD` */
  date: string;
  amount: Money;
  currency: string;
  description: string;
  merchant: string | null;
  categoryId: string | null;
  note: string | null;
  importJobId: string | null;
}
export interface TransactionFilter {
  from?: string;
  to?: string;
  accountId?: string;
  categoryId?: string;
  text?: string;
  /** Only rows without a category (internal: not part of the GraphQL filter). */
  uncategorized?: boolean;
}
/** Keyset cursor: transactions are ordered by (date desc, id desc). */
export interface PageCursor {
  date: string;
  id: string;
}
export interface NewTransaction {
  accountId: string;
  date: string;
  amount: Money;
  currency: string;
  description: string;
  merchant?: string | null;
  categoryId?: string | null;
  importJobId?: string | null;
  dedupeKey: string;
}
export interface TransactionPatch {
  categoryId?: string | null;
  merchant?: string | null;
  note?: string | null;
}
export interface CategoryData {
  kind: CategoryKind;
  color: string;
  name: string;
  parentId: string | null;
}

/** Persistence boundary of ledger. Every method is scoped by householdId (first argument). */
export abstract class LedgerRepository {
  /** Runs `fn` in one database transaction; other domains' repositories join it through `clientFor`. */
  abstract transaction<T>(fn: () => Promise<T>): Promise<T>;
  /** Idempotent and race-safe: creates the missing system categories. */
  abstract ensureSystemCategories(
    householdId: string,
    defs: readonly { systemKey: string; kind: CategoryKind; color: string }[],
  ): Promise<void>;
  abstract listCategories(householdId: string): Promise<CategoryView[]>;
  abstract findCategory(
    householdId: string,
    id: string,
  ): Promise<CategoryView | null>;
  abstract ownedCategoryIds(
    householdId: string,
    ids: string[],
  ): Promise<string[]>;
  abstract createCategory(
    householdId: string,
    data: CategoryData,
  ): Promise<CategoryView>;
  abstract updateCategory(
    householdId: string,
    id: string,
    patch: Partial<Pick<CategoryData, 'name' | 'color' | 'parentId'>>,
  ): Promise<CategoryView | null>;
  abstract deleteCategory(householdId: string, id: string): Promise<boolean>;

  abstract page(
    householdId: string,
    filter: TransactionFilter,
    after: PageCursor | null,
    take: number,
  ): Promise<TransactionView[]>;
  abstract updateTransaction(
    householdId: string,
    id: string,
    patch: TransactionPatch,
  ): Promise<TransactionView | null>;
  /**
   * Number of rows updated (ids outside the household are ignored). With `onlyUncategorized`, rows
   * that have a category by the time of the write keep it.
   */
  abstract setCategory(
    householdId: string,
    ids: string[],
    categoryId: string | null,
    onlyUncategorized?: boolean,
  ): Promise<number>;
  /** INSERT ... ON CONFLICT (accountId, dedupeKey) DO NOTHING; returns the inserted count. */
  abstract insertMany(
    householdId: string,
    rows: NewTransaction[],
  ): Promise<number>;
  /** Deletes the rows that came from one import job (ingestion rollback); returns the deleted count. */
  abstract deleteByImportJob(
    householdId: string,
    importJobId: string,
  ): Promise<number>;
  /** How many rows came from one import job. */
  abstract countByImportJob(
    householdId: string,
    importJobId: string,
  ): Promise<number>;
  /** Exact SQL SUM on NUMERIC, grouped by category, over `from..to` (inclusive, `YYYY-MM-DD`). */
  abstract aggregateByCategory(
    householdId: string,
    range: { from: string; to: string; accountId?: string },
  ): Promise<CategoryTotal[]>;
}
