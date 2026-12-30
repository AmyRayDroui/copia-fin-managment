import type { Money } from '@hl/money';
import type {
  CategoryKind,
  CategoryTotal,
  MonthCategoryTotal,
  TransactionKind,
  TransactionOrigin,
} from '../shared/index.js';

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
  origin: TransactionOrigin;
  kind: TransactionKind;
  /** Transfers only: the other account, when known. */
  counterpartAccountId: string | null;
  /** Transfers only: the same value on both sides of a pair. */
  transferPairId: string | null;
}
export type TransferPatch = Pick<
  TransactionView,
  'kind' | 'counterpartAccountId' | 'transferPairId'
>;
export interface TransactionFilter {
  from?: string;
  to?: string;
  accountId?: string;
  categoryId?: string;
  text?: string;
  kind?: TransactionKind;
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
  note?: string | null;
  importJobId?: string | null;
  origin?: TransactionOrigin;
  kind?: TransactionKind;
  counterpartAccountId?: string | null;
  dedupeKey: string;
}
export interface TransactionPatch {
  categoryId?: string | null;
  merchant?: string | null;
  note?: string | null;
}
/** What else can change on a manual row. */
export type ManualPatch = TransactionPatch &
  Partial<
    Pick<
      TransactionView,
      'accountId' | 'date' | 'amount' | 'currency' | 'description' | 'origin'
    >
  >;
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
  /** Runs `fn` once the open transaction commits; at once when there is none. */
  abstract afterCommit(fn: () => Promise<void>): Promise<void>;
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

  /** Without drafts, which have their own list. */
  abstract page(
    householdId: string,
    filter: TransactionFilter,
    after: PageCursor | null,
    take: number,
  ): Promise<TransactionView[]>;
  abstract findTransaction(
    householdId: string,
    id: string,
  ): Promise<TransactionView | null>;
  abstract updateTransaction(
    householdId: string,
    id: string,
    patch: ManualPatch,
  ): Promise<TransactionView | null>;
  /** Newest first. */
  abstract drafts(householdId: string): Promise<TransactionView[]>;
  /**
   * One import or new draft at a time per household, until the transaction ends. Without it, the
   * two sides of one purchase could arrive together and neither would see the other.
   */
  abstract lockDrafts(householdId: string): Promise<void>;
  /** Whether this draft is here, or was already replaced by its bank row. */
  abstract knowsDraft(householdId: string, key: string): Promise<boolean>;
  /** Drafts and the imported rows that could replace them, best match first. Locks the drafts. */
  abstract draftMatches(
    householdId: string,
    days: number,
  ): Promise<{ draftId: string; rowId: string }[]>;
  /** The imported row takes over what a person added to the draft. */
  abstract absorbDraft(
    householdId: string,
    draftId: string,
    rowId: string,
  ): Promise<void>;
  abstract createTransaction(
    householdId: string,
    row: NewTransaction,
  ): Promise<TransactionView>;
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
  /** Locks the given rows and the other side of any pair among them, until the transaction ends. */
  abstract lockWithPairs(
    householdId: string,
    ids: string[],
  ): Promise<TransactionView[]>;
  abstract setTransfer(
    householdId: string,
    id: string,
    patch: TransferPatch,
  ): Promise<void>;
  /**
   * Marks rows a rule matched. Whatever someone has touched since (a category, a transfer) stays,
   * and so does a row of the account itself.
   */
  abstract setTransferIfUntouched(
    householdId: string,
    ids: string[],
    counterpartAccountId: string,
  ): Promise<number>;
  /** Unpaired rows of other accounts with the opposite amount, dated `from..to`. */
  abstract oppositeRows(
    tx: TransactionView,
    householdId: string,
    range: { from: string; to: string },
  ): Promise<TransactionView[]>;
  /**
   * Returns the deleted count. The other side of a pair stays a transfer, but no longer points at a
   * row that is gone.
   */
  abstract deleteTransactions(
    householdId: string,
    ids: string[],
  ): Promise<number>;
  abstract idsOfImportJob(
    householdId: string,
    importJobId: string,
  ): Promise<string[]>;
  /** How many rows came from one import job. */
  abstract countByImportJob(
    householdId: string,
    importJobId: string,
  ): Promise<number>;
  /** Rows of one kind over `from..to` (inclusive). */
  abstract countKind(
    householdId: string,
    kind: TransactionKind,
    range: { from: string; to: string },
  ): Promise<number>;
  /**
   * Exact SQL SUM on NUMERIC, grouped by category, over `from..to` (inclusive, `YYYY-MM-DD`).
   * Transfers are left out: they are neither income nor expense.
   */
  abstract aggregateByCategory(
    householdId: string,
    range: { from: string; to: string; accountId?: string },
  ): Promise<CategoryTotal[]>;
  /** The same rows, per month. */
  abstract aggregateByMonth(
    householdId: string,
    range: { from: string; to: string },
  ): Promise<MonthCategoryTotal[]>;
}
