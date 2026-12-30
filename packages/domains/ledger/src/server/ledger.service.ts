import { AccountsService } from '@hl/accounts/server';
import { MessagingService } from '@hl/messaging/server';
import { MoneyScalar } from '@hl/money/server';
import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import { randomUUID } from 'node:crypto';
import {
  categoryKinds,
  DRAFT_DAYS,
  SYSTEM_CATEGORIES,
  TRANSACTIONS_CHANGED,
  transactionKinds,
  type CategoryTotal,
  type MonthCategoryTotal,
} from '../shared/index.js';
import {
  LedgerRepository,
  type CategoryView,
  type ManualPatch,
  type NewTransaction,
  type TransactionFilter,
  type TransactionPatch,
  type TransactionView,
} from './ledger.repository.js';

const fail = (code: string) => new GraphQLError(code, { extensions: { code } });

export const DEFAULT_PAGE = 50;
export const MAX_PAGE = 200;
export const MAX_BULK = 1000;
export const MAX_AMOUNT = 999_999_999_999.99; // fits NUMERIC(14,2)
export const MAX_DESCRIPTION = 200;
export const MAX_NOTE = 1000;
/** How far apart the two sides of a transfer may be when someone looks for the other side. */
export const PAIR_DAYS = 10;
export const MAX_CANDIDATES = 10;

export const isDay = (s: string) => {
  const d = new Date(s);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    !Number.isNaN(d.getTime()) &&
    d.toISOString().slice(0, 10) === s
  );
};
const shiftDay = (s: string, days: number) =>
  new Date(Date.parse(s) + days * 86_400_000).toISOString().slice(0, 10);
const daysApart = (a: string, b: string) =>
  Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const isColor = (s: string) => /^#[0-9a-fA-F]{6}$/.test(s);

function assertDay(s: string | undefined, code: string) {
  if (s !== undefined && !isDay(s)) throw fail(code);
}
const encodeCursor = (t: TransactionView) =>
  Buffer.from(`${t.date}|${t.id}`).toString('base64url');
function decodeCursor(cursor: string) {
  const [date, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  if (!date || !id || !isDay(date)) throw fail('INVALID_CURSOR');
  return { date, id };
}

export interface TransactionConnection {
  edges: { cursor: string; node: TransactionView }[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}
export interface ManualInput {
  accountId: string;
  date: string;
  /** Signed: negative is money out. */
  amount: number;
  description: string;
  categoryId?: string | null;
  note?: string | null;
}
export interface DraftInput {
  accountId: string;
  date: string;
  /** Signed: negative is money out. */
  amount: number;
  currency: string;
  /** May be empty: the other app does not always know the shop. */
  description: string;
  /** Names the purchase for good; the same one twice changes nothing. */
  key: string;
}
export interface CategoryInput {
  name: string;
  kind: string;
  color: string;
  parentId?: string | null;
}

/**
 * Lets a domain that depends on ledger tidy up its own rows when ledger data goes away (ledger may
 * not know about it, SPEC §5). Hooks run inside ledger's database transaction: use `clientFor`.
 */
export interface LedgerCleanup {
  categoryDeleted(tenant: TenantContext, categoryId: string): Promise<void>;
}

@Injectable()
export class LedgerService {
  private readonly log = new Logger(LedgerService.name);
  private readonly cleanups: LedgerCleanup[] = [];

  constructor(
    @Inject(LedgerRepository) private readonly repo: LedgerRepository,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(MessagingService) private readonly messaging: MessagingService,
  ) {}

  /** Called once per dependent domain, when its module starts. */
  registerCleanup(cleanup: LedgerCleanup): void {
    this.cleanups.push(cleanup);
  }

  /**
   * Published after the commit, so whoever reacts sees the new data. A failed publish must not
   * fail a write that already committed.
   */
  private async changed(tenant: TenantContext, count: number) {
    if (count === 0) return;
    await this.repo.afterCommit(async () => {
      try {
        await this.messaging.publish(TRANSACTIONS_CHANGED, {
          householdId: tenant.householdId,
          count,
        });
      } catch (e) {
        this.log.warn(
          `could not publish ${TRANSACTIONS_CHANGED}: ${String(e)}`,
        );
      }
    });
  }

  // ---- categories (system categories are created lazily, see categories()) ----

  /** Lazy seed: the first read of a household's categories creates its system categories (idempotent). */
  async categories(tenant: TenantContext): Promise<CategoryView[]> {
    await this.repo.ensureSystemCategories(
      tenant.householdId,
      SYSTEM_CATEGORIES,
    );
    return this.repo.listCategories(tenant.householdId);
  }

  private async requireCategory(tenant: TenantContext, id: string) {
    const found = await this.repo.findCategory(tenant.householdId, id);
    if (!found) throw fail('CATEGORY_NOT_FOUND');
    return found;
  }

  /** A parent must be a top-level category of the household (one level only, so no cycles). */
  private async checkParent(
    tenant: TenantContext,
    parentId: string,
    selfId?: string,
  ) {
    if (parentId === selfId) throw fail('INVALID_CATEGORY');
    if ((await this.requireCategory(tenant, parentId)).parentId !== null)
      throw fail('INVALID_CATEGORY');
  }

  private cleanName(name: string) {
    const n = name.trim();
    if (n === '' || n.length > 100) throw fail('INVALID_CATEGORY');
    return n;
  }

  async createCategory(
    tenant: TenantContext,
    input: CategoryInput,
  ): Promise<CategoryView> {
    const kind = (categoryKinds as readonly string[]).includes(input.kind)
      ? (input.kind as (typeof categoryKinds)[number])
      : null;
    if (!kind || !isColor(input.color)) throw fail('INVALID_CATEGORY');
    const name = this.cleanName(input.name);
    const parentId = input.parentId ?? null;
    if (parentId) await this.checkParent(tenant, parentId);
    return this.repo.createCategory(tenant.householdId, {
      kind,
      color: input.color,
      name,
      parentId,
    });
  }

  /** System categories keep their key-derived name (and parent); only their color can change. */
  async updateCategory(
    tenant: TenantContext,
    id: string,
    patch: {
      name?: string | null;
      color?: string | null;
      parentId?: string | null;
    },
  ): Promise<CategoryView> {
    const current = await this.requireCategory(tenant, id);
    const data: { name?: string; color?: string; parentId?: string | null } =
      {};
    if (patch.name != null) data.name = this.cleanName(patch.name);
    if (patch.color != null) {
      if (!isColor(patch.color)) throw fail('INVALID_CATEGORY');
      data.color = patch.color;
    }
    if (patch.parentId !== undefined) {
      if (patch.parentId) await this.checkParent(tenant, patch.parentId, id);
      data.parentId = patch.parentId;
    }
    if (
      current.systemKey &&
      (data.name !== undefined || data.parentId !== undefined)
    )
      throw fail('CATEGORY_SYSTEM_LOCKED');
    return (await this.repo.updateCategory(tenant.householdId, id, data))!;
  }

  /**
   * Transactions of a deleted category become uncategorized (FK ON DELETE SET NULL); its budgets
   * and rules go with it (see `registerCleanup`), all or nothing.
   */
  async deleteCategory(tenant: TenantContext, id: string): Promise<boolean> {
    if ((await this.requireCategory(tenant, id)).systemKey)
      throw fail('CATEGORY_SYSTEM_LOCKED');
    await this.repo.transaction(async () => {
      for (const c of this.cleanups) await c.categoryDeleted(tenant, id);
      await this.repo.deleteCategory(tenant.householdId, id);
    });
    await this.changed(tenant, 1);
    return true;
  }

  // ---- transactions ----

  async transactions(
    tenant: TenantContext,
    filter: TransactionFilter = {},
    after?: string | null,
    first?: number | null,
  ): Promise<TransactionConnection> {
    const take = first ?? DEFAULT_PAGE;
    if (!Number.isInteger(take) || take < 1 || take > MAX_PAGE)
      throw fail('INVALID_FILTER');
    assertDay(filter.from, 'INVALID_FILTER');
    assertDay(filter.to, 'INVALID_FILTER');
    if (filter.kind != null && !transactionKinds.includes(filter.kind))
      throw fail('INVALID_FILTER');
    const text = filter.text?.trim();
    const rows = await this.repo.page(
      tenant.householdId,
      { ...filter, text: text || undefined },
      after ? decodeCursor(after) : null,
      take + 1,
    );
    const nodes = rows.slice(0, take);
    return {
      edges: nodes.map((node) => ({ cursor: encodeCursor(node), node })),
      pageInfo: {
        hasNextPage: rows.length > take,
        endCursor: nodes.length ? encodeCursor(nodes.at(-1)!) : null,
      },
    };
  }

  async transaction(
    tenant: TenantContext,
    id: string,
  ): Promise<TransactionView> {
    const found = await this.repo.findTransaction(tenant.householdId, id);
    if (!found) throw fail('TRANSACTION_NOT_FOUND');
    return found;
  }

  private async assertCategory(
    tenant: TenantContext,
    id: string | null | undefined,
  ) {
    if (id) await this.requireCategory(tenant, id);
  }

  async updateTransaction(
    tenant: TenantContext,
    id: string,
    patch: TransactionPatch,
  ): Promise<TransactionView> {
    await this.assertCategory(tenant, patch.categoryId);
    const data: TransactionPatch = {};
    if (patch.categoryId !== undefined) data.categoryId = patch.categoryId;
    if (patch.merchant !== undefined) data.merchant = patch.merchant;
    if (patch.note !== undefined) data.note = patch.note;
    const updated = await this.repo.updateTransaction(
      tenant.householdId,
      id,
      data,
    );
    if (!updated) throw fail('TRANSACTION_NOT_FOUND');
    await this.changed(tenant, 1);
    return updated;
  }

  /**
   * Returns how many transactions were updated; ids outside the household are ignored.
   * `onlyUncategorized` (automatic rules) never replaces a category someone set in the meantime.
   */
  async bulkCategorize(
    tenant: TenantContext,
    ids: string[],
    categoryId: string | null,
    { onlyUncategorized = false } = {},
  ): Promise<number> {
    if (ids.length === 0 || ids.length > MAX_BULK)
      throw fail('INVALID_TRANSACTION');
    await this.assertCategory(tenant, categoryId);
    const count = await this.repo.setCategory(
      tenant.householdId,
      ids,
      categoryId,
      onlyUncategorized,
    );
    await this.changed(tenant, count);
    return count;
  }

  // ---- rows typed in by hand ----

  /** Checks the given fields only; the currency always follows the account. */
  private async manualFields(
    tenant: TenantContext,
    input: Partial<ManualInput>,
  ): Promise<ManualPatch> {
    const out: ManualPatch = {};
    if (input.amount != null) {
      try {
        MoneyScalar.parseValue(input.amount);
      } catch {
        throw fail('INVALID_TRANSACTION');
      }
      if (input.amount === 0 || Math.abs(input.amount) > MAX_AMOUNT)
        throw fail('INVALID_TRANSACTION');
      out.amount = input.amount;
    }
    if (input.date != null) {
      if (!isDay(input.date)) throw fail('INVALID_TRANSACTION');
      out.date = input.date;
    }
    if (input.description != null) {
      out.description = input.description.trim();
      if (!out.description || out.description.length > MAX_DESCRIPTION)
        throw fail('INVALID_TRANSACTION');
    }
    if (input.note !== undefined) {
      out.note = input.note?.trim() || null;
      if (out.note && out.note.length > MAX_NOTE)
        throw fail('INVALID_TRANSACTION');
    }
    if (input.categoryId !== undefined) {
      await this.assertCategory(tenant, input.categoryId);
      out.categoryId = input.categoryId;
    }
    if (input.accountId != null) {
      const account = (await this.accounts.list(tenant)).find(
        (a) => a.id === input.accountId,
      );
      if (!account) throw fail('ACCOUNT_NOT_FOUND');
      out.accountId = account.id;
      out.currency = account.currency;
    }
    return out;
  }

  /** `manual:<uuid>` can never equal an import's key, so a manual row never blocks an import. */
  async createTransaction(
    tenant: TenantContext,
    input: ManualInput,
  ): Promise<TransactionView> {
    const fields = await this.manualFields(tenant, input);
    const created = await this.repo.createTransaction(tenant.householdId, {
      ...(fields as Required<ManualPatch>), // every required input was checked above
      origin: 'manual',
      dedupeKey: `manual:${randomUUID()}`,
    });
    await this.changed(tenant, 1);
    return created;
  }

  private async lockManual(
    tenant: TenantContext,
    id: string,
    { orDraft = false } = {},
  ) {
    const rows = await this.repo.lockWithPairs(tenant.householdId, [id]);
    const row = rows.find((r) => r.id === id);
    if (!row || (row.origin === 'draft' && !orDraft))
      throw fail('TRANSACTION_NOT_FOUND');
    if (row.origin === 'import') throw fail('TRANSACTION_IMPORTED');
    return row;
  }

  /** Omitted (or null, where a value is required) = unchanged. */
  async updateManualTransaction(
    tenant: TenantContext,
    id: string,
    input: Partial<ManualInput>,
  ): Promise<TransactionView> {
    const patch = await this.manualFields(tenant, input);
    return this.repo.transaction(async () => {
      const row = await this.lockManual(tenant, id);
      const differs = (k: 'accountId' | 'date' | 'amount') =>
        patch[k] !== undefined && patch[k] !== row[k];
      // The two sides of a pair have to keep matching (INV-10).
      if (row.transferPairId && (differs('accountId') || differs('amount')))
        throw fail('TRANSACTION_PAIRED');
      if (
        row.kind === 'transfer' &&
        patch.accountId === row.counterpartAccountId
      )
        throw fail('INVALID_TRANSFER');
      const updated = await this.repo.updateTransaction(
        tenant.householdId,
        id,
        patch,
      );
      await this.changed(tenant, 1);
      return updated!; // locked above
    });
  }

  /** Imported rows go only with their import (rollback), so that importing again stays harmless. */
  async deleteTransaction(tenant: TenantContext, id: string): Promise<boolean> {
    return this.repo.transaction(async () => {
      await this.lockManual(tenant, id, { orDraft: true });
      return (await this.remove(tenant, [id])) === 1;
    });
  }

  // ---- drafts: purchases a connected app reported ----

  drafts(tenant: TenantContext): Promise<TransactionView[]> {
    return this.repo.drafts(tenant.householdId);
  }

  /**
   * Adds a draft, or nothing when it is known already. When its bank row is here before it, that
   * row takes it over at once. In either order exactly one expense is left.
   */
  async createDraft(tenant: TenantContext, input: DraftInput): Promise<void> {
    const { accountId, date, amount } = input;
    const fields = await this.manualFields(tenant, { accountId, date, amount });
    if (fields.currency !== input.currency) throw fail('INVALID_TRANSACTION');
    await this.repo.transaction(async () => {
      await this.repo.lockDrafts(tenant.householdId);
      if (await this.repo.knowsDraft(tenant.householdId, input.key)) return;
      await this.repo.createTransaction(tenant.householdId, {
        ...(fields as Required<ManualPatch>),
        description: input.description.trim().slice(0, MAX_DESCRIPTION),
        origin: 'draft',
        dedupeKey: input.key,
      });
      await this.mergeDrafts(tenant);
      await this.changed(tenant, 1);
    });
  }

  /** Paid in a way no import will show: from now on an ordinary row, as if typed in by hand. */
  async confirmDraft(
    tenant: TenantContext,
    id: string,
    description?: string | null,
  ): Promise<TransactionView> {
    return this.repo.transaction(async () => {
      const [row] = await this.repo.lockWithPairs(tenant.householdId, [id]);
      if (row?.origin !== 'draft') throw fail('DRAFT_NOT_FOUND');
      const name = row.description || description?.trim();
      if (!name || name.length > MAX_DESCRIPTION)
        throw fail('INVALID_TRANSACTION');
      const updated = await this.repo.updateTransaction(
        tenant.householdId,
        id,
        { origin: 'manual', description: name },
      );
      await this.changed(tenant, 1);
      return updated!; // locked above
    });
  }

  /**
   * Call it with `lockDrafts` held, after either side arrived: the bank's row stays, with the
   * draft's category and note, and the draft goes. A row replaces one draft at most.
   */
  private async mergeDrafts(tenant: TenantContext): Promise<void> {
    const used = new Set<string>();
    const merged: string[] = [];
    for (const { draftId, rowId } of await this.repo.draftMatches(
      tenant.householdId,
      DRAFT_DAYS,
    )) {
      if (used.has(draftId) || used.has(rowId)) continue;
      used.add(draftId).add(rowId);
      await this.repo.absorbDraft(tenant.householdId, draftId, rowId);
      merged.push(draftId);
    }
    await this.remove(tenant, merged);
  }

  // ---- transfers ----

  /**
   * Marks a row as a transfer, optionally to a known account, or paired with its other side. Both
   * sides of a pair are transfers of opposite amounts in different accounts (INV-10).
   */
  async markTransfer(
    tenant: TenantContext,
    id: string,
    to: { counterpartAccountId?: string | null; pairWithId?: string | null },
  ): Promise<TransactionView> {
    const { counterpartAccountId, pairWithId } = to;
    if (counterpartAccountId)
      await this.accounts.assertOwned(tenant, [counterpartAccountId]);
    return this.repo.transaction(async () => {
      const rows = await this.repo.lockWithPairs(
        tenant.householdId,
        pairWithId ? [id, pairWithId] : [id],
      );
      const get = (rowId: string) => {
        const row = rows.find((r) => r.id === rowId);
        if (!row || row.origin === 'draft') throw fail('TRANSACTION_NOT_FOUND');
        if (row.transferPairId) throw fail('TRANSFER_ALREADY_PAIRED');
        return row;
      };
      const row = get(id);
      const other = pairWithId ? get(pairWithId) : null;
      const counterpart = other?.accountId ?? counterpartAccountId ?? null;
      if (
        counterpart === row.accountId ||
        (counterpartAccountId && counterpartAccountId !== counterpart) ||
        (other &&
          (row.amount === 0 ||
            row.amount !== -other.amount ||
            row.currency !== other.currency))
      )
        throw fail('INVALID_TRANSFER');
      const patch = {
        kind: 'transfer' as const,
        counterpartAccountId: counterpart,
        transferPairId: other && randomUUID(),
      };
      await this.repo.setTransfer(tenant.householdId, id, patch);
      if (other)
        await this.repo.setTransfer(tenant.householdId, other.id, {
          ...patch,
          counterpartAccountId: row.accountId,
        });
      await this.changed(tenant, other ? 2 : 1);
      return { ...row, ...patch };
    });
  }

  /** For rules: see `setTransferIfUntouched`. Returns how many rows were marked. */
  async bulkMarkTransfer(
    tenant: TenantContext,
    ids: string[],
    counterpartAccountId: string,
  ): Promise<number> {
    if (ids.length === 0 || ids.length > MAX_BULK)
      throw fail('INVALID_TRANSACTION');
    await this.accounts.assertOwned(tenant, [counterpartAccountId]);
    const count = await this.repo.setTransferIfUntouched(
      tenant.householdId,
      ids,
      counterpartAccountId,
    );
    await this.changed(tenant, count);
    return count;
  }

  /** For domains that depend on ledger only: the household's account ids. */
  async accountIds(tenant: TenantContext): Promise<string[]> {
    return (await this.accounts.list(tenant)).map((a) => a.id);
  }

  /** Back to regular income or expense, on both sides of a pair. */
  async unmarkTransfer(
    tenant: TenantContext,
    id: string,
  ): Promise<TransactionView> {
    const patch = {
      kind: 'regular' as const,
      counterpartAccountId: null,
      transferPairId: null,
    };
    return this.repo.transaction(async () => {
      const rows = await this.repo.lockWithPairs(tenant.householdId, [id]);
      const row = rows.find((r) => r.id === id);
      if (!row) throw fail('TRANSACTION_NOT_FOUND');
      for (const r of rows)
        await this.repo.setTransfer(tenant.householdId, r.id, patch);
      await this.changed(tenant, rows.length);
      return { ...row, ...patch };
    });
  }

  /** Rows that could be the other side of this one, nearest date first. */
  async transferCandidates(
    tenant: TenantContext,
    id: string,
  ): Promise<TransactionView[]> {
    const row = await this.repo.findTransaction(tenant.householdId, id);
    if (!row) throw fail('TRANSACTION_NOT_FOUND');
    if (row.amount === 0) return [];
    const found = await this.repo.oppositeRows(row, tenant.householdId, {
      from: shiftDay(row.date, -PAIR_DAYS),
      to: shiftDay(row.date, PAIR_DAYS),
    });
    return found
      .sort((a, b) => daysApart(a.date, row.date) - daysApart(b.date, row.date))
      .slice(0, MAX_CANDIDATES);
  }

  /** How many transfers `aggregateByCategory` leaves out of the same range. */
  countTransfers(
    tenant: TenantContext,
    range: { from: string; to: string },
  ): Promise<number> {
    return this.repo.countKind(tenant.householdId, 'transfer', range);
  }

  /**
   * Bulk insert for ingestion; duplicates of (accountId, dedupeKey) are skipped. New rows replace
   * the drafts they match. Returns the inserted count.
   */
  async insertMany(
    tenant: TenantContext,
    rows: NewTransaction[],
  ): Promise<number> {
    if (rows.length === 0) return 0;
    for (const r of rows) {
      try {
        MoneyScalar.parseValue(r.amount); // kernel check: finite, at most 2 decimals
      } catch {
        throw fail('INVALID_TRANSACTION');
      }
      if (
        !isDay(r.date) ||
        !r.dedupeKey ||
        !/^[A-Z]{3}$/.test(r.currency) ||
        r.counterpartAccountId === r.accountId
      )
        throw fail('INVALID_TRANSACTION');
    }
    await this.accounts.assertOwned(
      tenant,
      rows.flatMap((r) => [
        r.accountId,
        ...(r.counterpartAccountId ? [r.counterpartAccountId] : []),
      ]),
    );
    const categoryIds = [
      ...new Set(rows.flatMap((r) => (r.categoryId ? [r.categoryId] : []))),
    ];
    if (categoryIds.length) {
      const owned = await this.repo.ownedCategoryIds(
        tenant.householdId,
        categoryIds,
      );
      if (owned.length !== categoryIds.length) throw fail('CATEGORY_NOT_FOUND');
    }
    return this.repo.transaction(async () => {
      await this.repo.lockDrafts(tenant.householdId);
      const inserted = await this.repo.insertMany(tenant.householdId, rows);
      if (inserted > 0) await this.mergeDrafts(tenant);
      await this.changed(tenant, inserted);
      return inserted;
    });
  }

  /** Removes only the rows inserted by one import job (ingestion rollback). Returns the deleted count. */
  async deleteByImportJob(
    tenant: TenantContext,
    importJobId: string,
  ): Promise<number> {
    return this.repo.transaction(async () => {
      const ids = await this.repo.idsOfImportJob(
        tenant.householdId,
        importJobId,
      );
      return this.remove(tenant, ids);
    });
  }

  /** Call inside `repo.transaction`: the rows and whatever points at them go together. */
  private async remove(tenant: TenantContext, ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const count = await this.repo.deleteTransactions(tenant.householdId, ids);
    await this.changed(tenant, count);
    return count;
  }

  /** Rows currently in the ledger that came from one import job. */
  countByImportJob(
    tenant: TenantContext,
    importJobId: string,
  ): Promise<number> {
    return this.repo.countByImportJob(tenant.householdId, importJobId);
  }

  /** Like `aggregateByCategory`, one row per month and category. */
  aggregateByMonth(
    tenant: TenantContext,
    range: { from: string; to: string },
  ): Promise<MonthCategoryTotal[]> {
    if (!isDay(range.from) || !isDay(range.to) || range.from > range.to)
      return Promise.reject(fail('INVALID_FILTER'));
    return this.repo.aggregateByMonth(tenant.householdId, range);
  }

  /**
   * Exact totals per category, without transfers and drafts: SQL SUM on NUMERIC, never summed as floats in
   * JS. For budgeting / insights.
   */
  aggregateByCategory(
    tenant: TenantContext,
    range: { from: string; to: string; accountId?: string },
  ): Promise<CategoryTotal[]> {
    if (!isDay(range.from) || !isDay(range.to) || range.from > range.to)
      return Promise.reject(fail('INVALID_FILTER'));
    return this.repo.aggregateByCategory(tenant.householdId, range);
  }
}
