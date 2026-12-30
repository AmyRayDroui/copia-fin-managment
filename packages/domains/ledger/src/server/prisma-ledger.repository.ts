import {
  afterCommit,
  clientFor,
  inTransaction,
  Prisma,
  type PrismaClient,
} from '@hl/db';
import type { OnModuleDestroy } from '@nestjs/common';
import type {
  CategoryKind,
  CategoryTotal,
  MonthCategoryTotal,
  TransactionKind,
} from '../shared/index.js';
import {
  LedgerRepository,
  type CategoryData,
  type CategoryView,
  type ManualPatch,
  type NewTransaction,
  type PageCursor,
  type TransactionFilter,
  type TransactionView,
  type TransferPatch,
} from './ledger.repository.js';
import { toMoney } from './money.js';

const categorySelect = {
  id: true,
  parentId: true,
  kind: true,
  color: true,
  systemKey: true,
  name: true,
} as const;

/** Which rows income, expense and budgets are made of: no transfers and no drafts. */
const COUNTED = Prisma.sql`"kind" = 'regular' AND "origin" <> 'draft'`;

/** Nobody goes through more than this; the newest come first. */
const MAX_DRAFTS = 200;

const day = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (s: string) => new Date(s);

type TxRow = Prisma.TransactionGetPayload<object>;
export const toView = (r: TxRow): TransactionView => ({
  id: r.id,
  accountId: r.accountId,
  date: day(r.date),
  amount: toMoney(r.amount),
  currency: r.currency,
  description: r.description,
  merchant: r.merchant,
  categoryId: r.categoryId,
  note: r.note,
  importJobId: r.importJobId,
  origin: r.origin,
  kind: r.kind,
  counterpartAccountId: r.counterpartAccountId,
  transferPairId: r.transferPairId,
});

const toRow = (householdId: string, r: NewTransaction) => ({
  ...r,
  householdId,
  date: asDate(r.date),
  amount: r.amount.toFixed(2),
});

// Covered by ledger.int.test.ts (real Postgres), not by the unit run.
export class PrismaLedgerRepository
  extends LedgerRepository
  implements OnModuleDestroy
{
  constructor(private readonly db: PrismaClient) {
    super();
  }

  /** Joins the caller's transaction (e.g. an import rollback) when there is one. */
  private get client() {
    return clientFor(this.db);
  }

  onModuleDestroy() {
    return this.db.$disconnect();
  }

  transaction<T>(fn: () => Promise<T>): Promise<T> {
    return inTransaction(this.db, fn);
  }

  afterCommit(fn: () => Promise<void>): Promise<void> {
    return afterCommit(fn);
  }

  async ensureSystemCategories(
    householdId: string,
    defs: readonly { systemKey: string; kind: CategoryKind; color: string }[],
  ): Promise<void> {
    await this.client.category.createMany({
      data: defs.map((d) => ({ ...d, householdId })),
      skipDuplicates: true,
    });
  }

  listCategories(householdId: string): Promise<CategoryView[]> {
    return this.client.category.findMany({
      where: { householdId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: categorySelect,
    });
  }

  findCategory(householdId: string, id: string): Promise<CategoryView | null> {
    return this.client.category.findFirst({
      where: { id, householdId },
      select: categorySelect,
    });
  }

  async ownedCategoryIds(householdId: string, ids: string[]) {
    const rows = await this.client.category.findMany({
      where: { householdId, id: { in: ids } },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  createCategory(
    householdId: string,
    data: CategoryData,
  ): Promise<CategoryView> {
    return this.client.category.create({
      data: { ...data, householdId },
      select: categorySelect,
    });
  }

  async updateCategory(
    householdId: string,
    id: string,
    patch: Partial<Pick<CategoryData, 'name' | 'color' | 'parentId'>>,
  ): Promise<CategoryView | null> {
    const { count } = await this.client.category.updateMany({
      where: { id, householdId },
      data: patch,
    });
    return count === 0 ? null : this.findCategory(householdId, id);
  }

  async deleteCategory(householdId: string, id: string): Promise<boolean> {
    // FKs: transactions and child categories fall back to NULL.
    const { count } = await this.client.category.deleteMany({
      where: { id, householdId },
    });
    return count > 0;
  }

  async page(
    householdId: string,
    f: TransactionFilter,
    after: PageCursor | null,
    take: number,
  ): Promise<TransactionView[]> {
    const rows = await this.client.transaction.findMany({
      where: {
        householdId,
        origin: { not: 'draft' },
        ...(f.accountId && { accountId: f.accountId }),
        ...(f.categoryId && { categoryId: f.categoryId }),
        ...(f.uncategorized && { categoryId: null }),
        ...(f.kind && { kind: f.kind }),
        ...((f.from || f.to) && {
          date: {
            ...(f.from && { gte: asDate(f.from) }),
            ...(f.to && { lte: asDate(f.to) }),
          },
        }),
        ...(f.text && {
          OR: [
            { description: { contains: f.text, mode: 'insensitive' } },
            { merchant: { contains: f.text, mode: 'insensitive' } },
          ],
        }),
        ...(after && {
          AND: [
            {
              OR: [
                { date: { lt: asDate(after.date) } },
                { date: asDate(after.date), id: { lt: after.id } },
              ],
            },
          ],
        }),
      },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      take,
    });
    return rows.map(toView);
  }

  async findTransaction(
    householdId: string,
    id: string,
  ): Promise<TransactionView | null> {
    const row = await this.client.transaction.findFirst({
      where: { id, householdId },
    });
    return row && toView(row);
  }

  async updateTransaction(
    householdId: string,
    id: string,
    { date, amount, ...patch }: ManualPatch,
  ): Promise<TransactionView | null> {
    const { count } = await this.client.transaction.updateMany({
      where: { id, householdId },
      data: {
        ...patch,
        ...(date !== undefined && { date: asDate(date) }),
        ...(amount !== undefined && { amount: amount.toFixed(2) }),
      },
    });
    return count === 0 ? null : this.findTransaction(householdId, id);
  }

  async setCategory(
    householdId: string,
    ids: string[],
    categoryId: string | null,
    onlyUncategorized = false,
  ): Promise<number> {
    const { count } = await this.client.transaction.updateMany({
      where: {
        householdId,
        id: { in: ids },
        ...(onlyUncategorized && { categoryId: null }),
      },
      data: { categoryId },
    });
    return count;
  }

  async insertMany(
    householdId: string,
    rows: NewTransaction[],
  ): Promise<number> {
    // skipDuplicates compiles to INSERT ... ON CONFLICT DO NOTHING; count = rows actually inserted.
    const { count } = await this.client.transaction.createMany({
      data: rows.map((r) => toRow(householdId, r)),
      skipDuplicates: true,
    });
    return count;
  }

  async drafts(householdId: string): Promise<TransactionView[]> {
    const rows = await this.client.transaction.findMany({
      where: { householdId, origin: 'draft' },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      take: MAX_DRAFTS,
    });
    return rows.map(toView);
  }

  async lockDrafts(householdId: string): Promise<void> {
    await this.client
      .$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`drafts:${householdId}`}, 0))`;
  }

  async knowsDraft(householdId: string, key: string): Promise<boolean> {
    const found = await this.client.transaction.findFirst({
      where: { householdId, OR: [{ dedupeKey: key }, { mergedDraftKey: key }] },
      select: { id: true },
    });
    return found !== null;
  }

  draftMatches(
    householdId: string,
    days: number,
  ): Promise<{ draftId: string; rowId: string }[]> {
    return this.client.$queryRaw<{ draftId: string; rowId: string }[]>`
      SELECT d."id" AS "draftId", r."id" AS "rowId"
      FROM "Transaction" d
      JOIN "Transaction" r
        ON r."householdId" = d."householdId"
        AND r."amount" = d."amount" AND r."currency" = d."currency"
        AND r."date" BETWEEN d."date" - ${days}::int AND d."date" + ${days}::int
      WHERE d."householdId" = ${householdId} AND d."origin" = 'draft'
        AND r."origin" = 'import' AND r."kind" = 'regular' AND r."mergedDraftKey" IS NULL
      ORDER BY (r."accountId" = d."accountId") DESC, ABS(r."date" - d."date"),
               d."date", d."id", r."id"
      FOR UPDATE OF d`;
  }

  async absorbDraft(
    householdId: string,
    draftId: string,
    rowId: string,
  ): Promise<void> {
    await this.client.$executeRaw`
      UPDATE "Transaction" r
      SET "categoryId" = COALESCE(d."categoryId", r."categoryId"),
          "note" = COALESCE(r."note", d."note"),
          "mergedDraftKey" = d."dedupeKey"
      FROM "Transaction" d
      WHERE r."id" = ${rowId} AND r."householdId" = ${householdId}
        AND d."id" = ${draftId} AND d."householdId" = ${householdId}`;
  }

  async createTransaction(
    householdId: string,
    row: NewTransaction,
  ): Promise<TransactionView> {
    return toView(
      await this.client.transaction.create({ data: toRow(householdId, row) }),
    );
  }

  async lockWithPairs(
    householdId: string,
    ids: string[],
  ): Promise<TransactionView[]> {
    // Always in id order, so two people working on the two sides of a pair cannot deadlock.
    const locked = await this.client.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Transaction"
      WHERE "householdId" = ${householdId} AND (
        "id" IN (${Prisma.join(ids)}) OR "transferPairId" IN (
          SELECT "transferPairId" FROM "Transaction"
          WHERE "householdId" = ${householdId} AND "id" IN (${Prisma.join(ids)})
        ))
      ORDER BY "id" FOR UPDATE`;
    const rows = await this.client.transaction.findMany({
      where: { householdId, id: { in: locked.map((r) => r.id) } },
    });
    return rows.map(toView);
  }

  async setTransfer(
    householdId: string,
    id: string,
    patch: TransferPatch,
  ): Promise<void> {
    await this.client.transaction.updateMany({
      where: { id, householdId },
      data: patch,
    });
  }

  async setTransferIfUntouched(
    householdId: string,
    ids: string[],
    counterpartAccountId: string,
  ): Promise<number> {
    const { count } = await this.client.transaction.updateMany({
      where: {
        householdId,
        id: { in: ids },
        kind: 'regular',
        origin: { not: 'draft' },
        categoryId: null,
        accountId: { not: counterpartAccountId },
      },
      data: { kind: 'transfer', counterpartAccountId },
    });
    return count;
  }

  async oppositeRows(
    tx: TransactionView,
    householdId: string,
    range: { from: string; to: string },
  ): Promise<TransactionView[]> {
    const rows = await this.client.transaction.findMany({
      where: {
        householdId,
        origin: { not: 'draft' },
        accountId: { not: tx.accountId },
        amount: (-tx.amount).toFixed(2),
        currency: tx.currency,
        transferPairId: null,
        date: { gte: asDate(range.from), lte: asDate(range.to) },
      },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      take: 100,
    });
    return rows.map(toView);
  }

  countKind(
    householdId: string,
    kind: TransactionKind,
    range: { from: string; to: string },
  ): Promise<number> {
    return this.client.transaction.count({
      where: {
        householdId,
        kind,
        date: { gte: asDate(range.from), lte: asDate(range.to) },
      },
    });
  }

  async deleteTransactions(
    householdId: string,
    ids: string[],
  ): Promise<number> {
    // Arrays, not IN lists: an import can have more rows than a statement may have parameters.
    await this.client.$executeRaw`
      UPDATE "Transaction" SET "transferPairId" = NULL
      WHERE "householdId" = ${householdId}
        AND "id" <> ALL(${ids}::text[])
        AND "transferPairId" IN (
          SELECT "transferPairId" FROM "Transaction"
          WHERE "householdId" = ${householdId} AND "id" = ANY(${ids}::text[])
        )`;
    return this.client.$executeRaw`
      DELETE FROM "Transaction"
      WHERE "householdId" = ${householdId} AND "id" = ANY(${ids}::text[])`;
  }

  async idsOfImportJob(
    householdId: string,
    importJobId: string,
  ): Promise<string[]> {
    const rows = await this.client.transaction.findMany({
      where: { householdId, importJobId },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  countByImportJob(householdId: string, importJobId: string): Promise<number> {
    return this.client.transaction.count({
      where: { householdId, importJobId },
    });
  }

  async aggregateByCategory(
    householdId: string,
    r: { from: string; to: string; accountId?: string },
  ): Promise<CategoryTotal[]> {
    const rows = await this.client.$queryRaw<
      { categoryId: string | null; total: { toString(): string }; n: number }[]
    >`
      SELECT "categoryId", SUM("amount") AS total, COUNT(*)::int AS n
      FROM "Transaction"
      WHERE "householdId" = ${householdId} AND ${COUNTED}
        AND "date" >= ${r.from}::date AND "date" <= ${r.to}::date
        ${r.accountId ? Prisma.sql`AND "accountId" = ${r.accountId}` : Prisma.empty}
      -- uncategorized inflows and outflows stay apart, so a salary is not netted away by spending
      GROUP BY "categoryId", ("categoryId" IS NULL AND "amount" > 0)
      ORDER BY "categoryId" NULLS LAST, total DESC`;
    return rows.map((x) => ({
      categoryId: x.categoryId,
      total: toMoney(x.total),
      count: x.n,
    }));
  }

  async aggregateByMonth(
    householdId: string,
    r: { from: string; to: string },
  ): Promise<MonthCategoryTotal[]> {
    const rows = await this.client.$queryRaw<
      {
        month: string;
        categoryId: string | null;
        total: { toString(): string };
        n: number;
      }[]
    >`
      SELECT to_char("date", 'YYYY-MM') AS month, "categoryId",
             SUM("amount") AS total, COUNT(*)::int AS n
      FROM "Transaction"
      WHERE "householdId" = ${householdId} AND ${COUNTED}
        AND "date" >= ${r.from}::date AND "date" <= ${r.to}::date
      GROUP BY month, "categoryId", ("categoryId" IS NULL AND "amount" > 0)
      ORDER BY month, "categoryId" NULLS LAST, total DESC`;
    return rows.map((x) => ({
      month: x.month,
      categoryId: x.categoryId,
      total: toMoney(x.total),
      count: x.n,
    }));
  }
}
