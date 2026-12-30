import { AccountsService } from '@hl/accounts/server';
import { MessagingService } from '@hl/messaging/server';
import { MoneyScalar } from '@hl/money/server';
import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import {
  categoryKinds,
  SYSTEM_CATEGORIES,
  TRANSACTIONS_CHANGED,
  type CategoryTotal,
} from '../shared/index.js';
import {
  LedgerRepository,
  type CategoryView,
  type NewTransaction,
  type TransactionFilter,
  type TransactionPatch,
  type TransactionView,
} from './ledger.repository.js';

const fail = (code: string) => new GraphQLError(code, { extensions: { code } });

export const DEFAULT_PAGE = 50;
export const MAX_PAGE = 200;
export const MAX_BULK = 1000;

const isDay = (s: string) => {
  const d = new Date(s);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    !Number.isNaN(d.getTime()) &&
    d.toISOString().slice(0, 10) === s
  );
};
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

  /** A failed publish must not fail (or roll back) a write that already committed. */
  private async changed(tenant: TenantContext, count: number) {
    if (count === 0) return;
    try {
      await this.messaging.publish(TRANSACTIONS_CHANGED, {
        householdId: tenant.householdId,
        count,
      });
    } catch (e) {
      this.log.warn(`could not publish ${TRANSACTIONS_CHANGED}: ${String(e)}`);
    }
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

  /** Bulk insert for ingestion; duplicates of (accountId, dedupeKey) are skipped. Returns the inserted count. */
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
      if (!isDay(r.date) || !r.dedupeKey || !/^[A-Z]{3}$/.test(r.currency))
        throw fail('INVALID_TRANSACTION');
    }
    await this.accounts.assertOwned(
      tenant,
      rows.map((r) => r.accountId),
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
    const inserted = await this.repo.insertMany(tenant.householdId, rows);
    await this.changed(tenant, inserted);
    return inserted;
  }

  /** Removes only the rows inserted by one import job (ingestion rollback). Returns the deleted count. */
  async deleteByImportJob(
    tenant: TenantContext,
    importJobId: string,
  ): Promise<number> {
    const count = await this.repo.deleteByImportJob(
      tenant.householdId,
      importJobId,
    );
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

  /** Exact totals per category: SQL SUM on NUMERIC, never summed as floats in JS. For budgeting / insights. */
  aggregateByCategory(
    tenant: TenantContext,
    range: { from: string; to: string; accountId?: string },
  ): Promise<CategoryTotal[]> {
    if (!isDay(range.from) || !isDay(range.to) || range.from > range.to)
      return Promise.reject(fail('INVALID_FILTER'));
    return this.repo.aggregateByCategory(tenant.householdId, range);
  }
}
