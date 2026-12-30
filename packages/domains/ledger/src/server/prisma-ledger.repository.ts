import { clientFor, inTransaction, Prisma, type PrismaClient } from '@hl/db';
import type { OnModuleDestroy } from '@nestjs/common';
import type { CategoryKind, CategoryTotal } from '../shared/index.js';
import {
  LedgerRepository,
  type CategoryData,
  type CategoryView,
  type NewTransaction,
  type PageCursor,
  type TransactionFilter,
  type TransactionPatch,
  type TransactionView,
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

const day = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (s: string) => new Date(s);

type TxRow = Prisma.TransactionGetPayload<object>;
const toView = (r: TxRow): TransactionView => ({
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
});

// Covered by ledger.int.test.ts (real Postgres), not by the unit run.
export class PrismaLedgerRepository
  extends LedgerRepository
  implements OnModuleDestroy
{
  constructor(private readonly db: PrismaClient) {
    super();
  }

  onModuleDestroy() {
    return this.db.$disconnect();
  }

  transaction<T>(fn: () => Promise<T>): Promise<T> {
    return inTransaction(this.db, fn);
  }

  async ensureSystemCategories(
    householdId: string,
    defs: readonly { systemKey: string; kind: CategoryKind; color: string }[],
  ): Promise<void> {
    await this.db.category.createMany({
      data: defs.map((d) => ({ ...d, householdId })),
      skipDuplicates: true,
    });
  }

  listCategories(householdId: string): Promise<CategoryView[]> {
    return this.db.category.findMany({
      where: { householdId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: categorySelect,
    });
  }

  findCategory(householdId: string, id: string): Promise<CategoryView | null> {
    return this.db.category.findFirst({
      where: { id, householdId },
      select: categorySelect,
    });
  }

  async ownedCategoryIds(householdId: string, ids: string[]) {
    const rows = await this.db.category.findMany({
      where: { householdId, id: { in: ids } },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  createCategory(
    householdId: string,
    data: CategoryData,
  ): Promise<CategoryView> {
    return this.db.category.create({
      data: { ...data, householdId },
      select: categorySelect,
    });
  }

  async updateCategory(
    householdId: string,
    id: string,
    patch: Partial<Pick<CategoryData, 'name' | 'color' | 'parentId'>>,
  ): Promise<CategoryView | null> {
    const { count } = await this.db.category.updateMany({
      where: { id, householdId },
      data: patch,
    });
    return count === 0 ? null : this.findCategory(householdId, id);
  }

  async deleteCategory(householdId: string, id: string): Promise<boolean> {
    // FKs: transactions and child categories fall back to NULL.
    const { count } = await clientFor(this.db).category.deleteMany({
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
    const rows = await this.db.transaction.findMany({
      where: {
        householdId,
        ...(f.accountId && { accountId: f.accountId }),
        ...(f.categoryId && { categoryId: f.categoryId }),
        ...(f.uncategorized && { categoryId: null }),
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

  async updateTransaction(
    householdId: string,
    id: string,
    patch: TransactionPatch,
  ): Promise<TransactionView | null> {
    const { count } = await this.db.transaction.updateMany({
      where: { id, householdId },
      data: patch,
    });
    if (count === 0) return null;
    const row = await this.db.transaction.findFirst({
      where: { id, householdId },
    });
    return row && toView(row);
  }

  async setCategory(
    householdId: string,
    ids: string[],
    categoryId: string | null,
    onlyUncategorized = false,
  ): Promise<number> {
    const { count } = await this.db.transaction.updateMany({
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
    const { count } = await this.db.transaction.createMany({
      data: rows.map((r) => ({
        ...r,
        householdId,
        date: asDate(r.date),
        amount: r.amount.toFixed(2),
      })),
      skipDuplicates: true,
    });
    return count;
  }

  async deleteByImportJob(
    householdId: string,
    importJobId: string,
  ): Promise<number> {
    // joins the caller's transaction (ingestion rollback) when there is one
    const { count } = await clientFor(this.db).transaction.deleteMany({
      where: { householdId, importJobId },
    });
    return count;
  }

  countByImportJob(householdId: string, importJobId: string): Promise<number> {
    return this.db.transaction.count({ where: { householdId, importJobId } });
  }

  async aggregateByCategory(
    householdId: string,
    r: { from: string; to: string; accountId?: string },
  ): Promise<CategoryTotal[]> {
    const rows = await this.db.$queryRaw<
      { categoryId: string | null; total: { toString(): string }; n: number }[]
    >`
      SELECT "categoryId", SUM("amount") AS total, COUNT(*)::int AS n
      FROM "Transaction"
      WHERE "householdId" = ${householdId}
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
}
