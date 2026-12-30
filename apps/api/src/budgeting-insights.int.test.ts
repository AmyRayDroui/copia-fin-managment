// T5.3: budgeting + insights math on the seeded demo dataset, against real Postgres.
import 'reflect-metadata';
import { AccountsModule, AccountsService } from '@hl/accounts/server';
import { BudgetingModule, BudgetingService } from '@hl/budgeting/server';
import {
  CategorizationModule,
  CategorizationService,
} from '@hl/categorization/server';
import { createPrismaClient, type PrismaClient } from '@hl/db';
import { InsightsModule, InsightsService } from '@hl/insights/server';
import { LedgerModule, LedgerService } from '@hl/ledger/server';
import { MessagingService } from '@hl/messaging/server';
import { RealtimeService } from '@hl/realtime/server';
import { Global, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateTransactions, SEED_MONTHS } from './seed-data.js';

@Global()
@Module({
  providers: [
    {
      provide: MessagingService,
      useValue: { publish: async () => {}, consume: async () => {} },
    },
    { provide: RealtimeService, useValue: {} },
  ],
  exports: [MessagingService, RealtimeService],
})
class StubMessaging {}

const A = { householdId: 'hh-seeded' }; // the generated demo year
const B = { householdId: 'hh-edges' }; // hand-made boundary rows only
const months = Array.from(
  { length: SEED_MONTHS },
  (_, i) => `2026-${String(i + 1).padStart(2, '0')}`,
);

describe('budgeting + insights math (real Postgres)', () => {
  let pg: StartedPostgreSqlContainer;
  let db: PrismaClient;
  let ledger: LedgerService;
  let budgeting: BudgetingService;
  let insights: InsightsService;
  let rules: CategorizationService;
  let closeApp: () => Promise<void>;
  let accounts: AccountsService;

  /** Independent ground truth: plain SQL over the table, never the ledger aggregate. */
  const sqlMonth = async (householdId: string, month: string) => {
    const [r] = await db.$queryRaw<
      { income: string; expense: string; net: string }[]
    >`
      SELECT COALESCE(SUM(t."amount") FILTER (WHERE c."kind" = 'income'), 0)::text AS income,
             COALESCE(-SUM(t."amount") FILTER (WHERE c."kind" = 'expense'), 0)::text AS expense,
             COALESCE(SUM(t."amount"), 0)::text AS net
      FROM "Transaction" t LEFT JOIN "Category" c ON c."id" = t."categoryId"
      WHERE t."householdId" = ${householdId} AND to_char(t."date", 'YYYY-MM') = ${month}`;
    return {
      income: Number(r!.income),
      expense: Number(r!.expense),
      net: Number(r!.net),
    };
  };

  beforeAll(async () => {
    pg = await new PostgreSqlContainer('postgres:18-alpine').start();
    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: new URL('../../../packages/db', import.meta.url),
      env: { ...process.env, DATABASE_URL: pg.getConnectionUri() },
      stdio: 'pipe',
    });
    db = createPrismaClient(pg.getConnectionUri());
    const opts = { useFactory: () => ({ databaseUrl: pg.getConnectionUri() }) };
    const accountsM = AccountsModule.registerAsync(opts);
    const ledgerM = LedgerModule.registerAsync({
      imports: [accountsM],
      ...opts,
    });
    const app = await NestFactory.createApplicationContext(
      {
        module: class TestRoot {},
        imports: [
          StubMessaging,
          accountsM,
          ledgerM,
          BudgetingModule.registerAsync({ imports: [ledgerM], ...opts }),
          CategorizationModule.registerAsync({ imports: [ledgerM], ...opts }),
          InsightsModule.register({ imports: [ledgerM] }),
        ],
      },
      { logger: false },
    );
    closeApp = () => app.close();
    ledger = app.get(LedgerService);
    budgeting = app.get(BudgetingService);
    insights = app.get(InsightsService);
    rules = app.get(CategorizationService);
    accounts = app.get(AccountsService);

    // Household A: the deterministic generated year.
    const catsA = new Map(
      (await ledger.categories(A)).map((c) => [c.systemKey, c.id]),
    );
    const accA = await accounts.create(A, {
      name: 'Main',
      type: 'bank',
      currency: 'ILS',
    });
    await db.transaction.createMany({
      data: generateTransactions().map((t, i) => ({
        householdId: A.householdId,
        accountId: accA.id,
        date: new Date(t.date),
        amount: t.amount.toFixed(2),
        currency: 'ILS',
        description: t.description,
        categoryId: catsA.get(t.category)!,
        dedupeKey: `seed-${i}`,
      })),
    });

    // Household B: boundary rows, each amount distinct so any misplaced row changes a total.
    const catsB = new Map(
      (await ledger.categories(B)).map((c) => [c.systemKey, c.id]),
    );
    const accB = await accounts.create(B, {
      name: 'Edge',
      type: 'bank',
      currency: 'ILS',
    });
    const edge = (date: string, amount: number, cat: string | null) => ({
      accountId: accB.id,
      date,
      amount,
      currency: 'ILS',
      description: `edge ${date}`,
      categoryId: cat ? catsB.get(cat)! : null,
      dedupeKey: `${date}|${amount}`,
    });
    await ledger.insertMany(B, [
      edge('2025-12-31', -10.1, 'groceries'), // last day of the previous month
      edge('2026-01-01', -0.1, 'groceries'), // first day
      edge('2026-01-31', -0.2, 'groceries'), // last day
      edge('2026-02-01', -0.3, 'groceries'),
      edge('2026-02-28', -0.4, 'groceries'), // last day, non-leap year
      edge('2026-03-01', 25.05, 'groceries'), // refund: positive amount in an expense category
      edge('2026-03-15', 1000.1, 'salary'),
      edge('2026-03-16', -3.3, null), // uncategorized outflow
      edge('2028-02-29', -1.11, 'groceries'), // leap day
      edge('2028-03-01', -2.22, 'groceries'),
    ]);
  }, 180_000);

  afterAll(async () => {
    await closeApp?.();
    await db?.$disconnect();
    await pg?.stop();
  });

  it('uncategorized money in and out are not netted against each other', async () => {
    const C = { householdId: 'hh-uncategorized' };
    const { id: accountId } = await accounts.create(C, {
      name: 'Main',
      type: 'bank',
      currency: 'ILS',
    });
    await ledger.insertMany(
      C,
      [1000, -400].map((amount) => ({
        accountId,
        date: '2026-04-05',
        amount,
        currency: 'ILS',
        description: 'x',
        dedupeKey: String(amount),
      })),
    );
    expect(await insights.monthSummary(C, '2026-04')).toMatchObject({
      income: 1000,
      expense: 400,
      net: 600,
    });
  });

  it('card month: a card payment marked as a transfer is not counted on top of the purchases', async () => {
    const E = { householdId: 'hh-card-month' };
    const account = (name: string, type: string) =>
      accounts.create(E, { name, type, currency: 'ILS' });
    const bank = await account('Bank', 'bank');
    const card = await account('Card', 'card');
    const shopping = (await ledger.categories(E)).find(
      (c) => c.systemKey === 'shopping',
    )!.id;
    const row = (accountId: string, amount: number, over = {}) => ({
      accountId,
      date: '2026-05-10',
      amount,
      currency: 'ILS',
      description: 'x',
      dedupeKey: `${accountId}${amount}`,
      ...over,
    });
    await ledger.insertMany(E, [
      row(bank.id, 9000),
      row(bank.id, -3000, { categoryId: shopping, description: 'Payment' }),
      row(card.id, -1000, { categoryId: shopping }),
      row(card.id, -1999.5, { categoryId: shopping }),
      row(card.id, -0.5),
    ]);
    await budgeting.setBudget(E, {
      categoryId: shopping,
      month: '2026-05',
      planned: 3500,
    });
    const month = async () => {
      const s = await insights.monthSummary(E, '2026-05');
      const [budget] = await budgeting.budgets(E, '2026-05');
      return [s.income, s.expense, s.net, budget!.actual, s.transfersLeftOut];
    };
    expect(await month()).toEqual([9000, 6000, 3000, 5999.5, 0]);

    const { edges } = await ledger.transactions(E, { text: 'Payment' });
    const payment = edges[0]!.node.id;
    await ledger.markTransfer(E, payment, { counterpartAccountId: card.id });
    expect(await month()).toEqual([9000, 3000, 6000, 2999.5, 1]);

    await ledger.unmarkTransfer(E, payment);
    expect(await month()).toEqual([9000, 6000, 3000, 5999.5, 0]);
  });

  it('deleting a category deletes its budgets and rules with it, or nothing at all', async () => {
    const D = { householdId: 'hh-delete-category' };
    const { id: categoryId } = await ledger.createCategory(D, {
      name: 'Pets',
      kind: 'expense',
      color: '#aabbcc',
    });
    const mine = { householdId: D.householdId, categoryId };
    for (const month of ['2026-04', '2026-05'])
      await budgeting.setBudget(D, { categoryId, month, planned: 100 });
    await rules.create(D, {
      match: 'contains',
      pattern: 'vet',
      categoryId,
      priority: 1,
    });
    const left = async () => [
      await db.category.count({ where: { id: categoryId } }),
      await db.budget.count({ where: mine }),
      await db.rule.count({ where: mine }),
    ];
    let broken = true;
    ledger.registerCleanup({
      categoryDeleted: async () => {
        if (broken) throw new Error('injected failure after the other hooks');
      },
    });
    await expect(ledger.deleteCategory(D, categoryId)).rejects.toThrow(
      'injected',
    );
    expect(await left()).toEqual([1, 2, 1]);
    broken = false;
    await ledger.deleteCategory(D, categoryId);
    expect(await left()).toEqual([0, 0, 0]);
  });

  it('month boundaries: first and last day belong to their month only', async () => {
    expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(-840); // TZ=UTC+14 from the config
    const jan = await insights.monthSummary(B, '2026-01');
    expect(jan).toMatchObject({ income: 0, expense: 0.3, net: -0.3 }); // 12-31 and 02-01 excluded
    const feb = await insights.monthSummary(B, '2026-02');
    expect(feb).toMatchObject({ expense: 0.7, net: -0.7 }); // 02-01 + 02-28, not 03-01
    const dec = await insights.monthSummary(B, '2025-12');
    expect(dec).toMatchObject({ expense: 10.1 });
    expect((await insights.monthSummary(B, '2028-02')).expense).toBe(1.11); // leap day in Feb
    expect((await insights.monthSummary(B, '2028-03')).expense).toBe(2.22);
  });

  it('refunds: a positive amount in an expense category reduces expense', async () => {
    const mar = await insights.monthSummary(B, '2026-03');
    // groceries nets +25.05 (refund) -> expense -25.05; uncategorized -3.30 -> expense 3.30
    expect(mar).toMatchObject({
      income: 1000.1,
      expense: -21.75,
      net: 1021.85,
    });
    expect(
      mar.byCategory.find((c) => c.kind === 'expense' && c.categoryId),
    ).toMatchObject({ total: -25.05 });
    await budgeting.setBudget(B, {
      categoryId: mar.byCategory.find(
        (c) => c.categoryId && c.total === -25.05,
      )!.categoryId!,
      month: '2026-03',
      planned: 100,
    });
    expect(await budgeting.budgets(B, '2026-03')).toMatchObject([
      { planned: 100, actual: -25.05, remaining: 125.05 },
    ]);
  });

  it('every seeded month equals plain SQL SUM exactly (income, expense, net, trend)', async () => {
    for (const month of months) {
      const s = await insights.monthSummary(A, month);
      const sql = await sqlMonth(A.householdId, month);
      expect({ income: s.income, expense: s.expense, net: s.net }).toEqual(sql);
      expect(s.trend.at(-1)).toEqual({ month, ...sql });
      expect(s.trend).toHaveLength(6);
      for (const t of s.trend)
        expect(t).toEqual({
          month: t.month,
          ...(await sqlMonth(A.householdId, t.month)),
        });
    }
  });

  it('per-category totals and budget actuals equal SQL SUM per category', async () => {
    const rows = await db.$queryRaw<
      { id: string; kind: string; total: string }[]
    >`
      SELECT c."id", c."kind"::text AS kind, SUM(t."amount")::text AS total
      FROM "Transaction" t JOIN "Category" c ON c."id" = t."categoryId"
      WHERE t."householdId" = ${A.householdId} AND to_char(t."date", 'YYYY-MM') = '2026-05'
      GROUP BY c."id", c."kind"`;
    const s = await insights.monthSummary(A, '2026-05');
    expect(s.byCategory).toHaveLength(rows.length);
    for (const r of rows) {
      const expected =
        r.kind === 'expense' ? -Number(r.total) : Number(r.total);
      expect(s.byCategory.find((c) => c.categoryId === r.id)!.total).toBe(
        expected,
      );
      await budgeting.setBudget(A, {
        categoryId: r.id,
        month: '2026-05',
        planned: 1000,
      });
    }
    const lines = await budgeting.budgets(A, '2026-05');
    expect(lines).toHaveLength(rows.length);
    for (const l of lines) {
      const r = rows.find((x) => x.id === l.categoryId)!;
      expect(l.actual).toBe(
        r.kind === 'expense' ? -Number(r.total) : Number(r.total),
      );
      expect(l.remaining).toBe(Math.round((1000 - l.actual) * 100) / 100);
    }
  });

  it('setBudget upserts one row per household/category/month and isolates households', async () => {
    const cat = (await ledger.categories(A)).find(
      (c) => c.systemKey === 'groceries',
    )!.id;
    await budgeting.setBudget(A, {
      categoryId: cat,
      month: '2026-06',
      planned: 10.5,
    });
    await budgeting.setBudget(A, {
      categoryId: cat,
      month: '2026-06',
      planned: 20.25,
    });
    expect(
      await db.budget.count({
        where: {
          householdId: A.householdId,
          categoryId: cat,
          month: '2026-06',
        },
      }),
    ).toBe(1);
    expect((await budgeting.budgets(A, '2026-06'))[0]!.planned).toBe(20.25);
    expect(await budgeting.budgets(B, '2026-06')).toEqual([]);
    const [col] = await db.$queryRaw<
      { numeric_precision: number; numeric_scale: number }[]
    >`
      SELECT numeric_precision, numeric_scale FROM information_schema.columns
      WHERE table_name = 'Budget' AND column_name = 'planned'`;
    expect(col).toEqual({ numeric_precision: 14, numeric_scale: 2 });
  });
});
