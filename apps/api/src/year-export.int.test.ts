// The year and the export against real Postgres: both must say exactly what the dashboard says.
import 'reflect-metadata';
import { AccountsModule, AccountsService } from '@hl/accounts/server';
import { BillsModule } from '@hl/bills/server';
import { createPrismaClient, type PrismaClient } from '@hl/db';
import { ExportsModule, ExportsService } from '@hl/exports/server';
import { GoalsModule } from '@hl/goals/server';
import { InsightsModule, InsightsService } from '@hl/insights/server';
import { LedgerModule, LedgerService } from '@hl/ledger/server';
import { MessagingService } from '@hl/messaging/server';
import { sum } from '@hl/money';
import { NetWorthModule } from '@hl/networth/server';
import { RealtimeService } from '@hl/realtime/server';
import { Global, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateTransactions } from './seed-data.js';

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

const A = { householdId: 'hh-year' };
const B = { householdId: 'hh-other' };

describe('year and export (real Postgres)', () => {
  let pg: StartedPostgreSqlContainer;
  let db: PrismaClient;
  let ledger: LedgerService;
  let insights: InsightsService;
  let exports: ExportsService;
  let closeApp: () => Promise<void>;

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
    const billsM = BillsModule.registerAsync({
      imports: [accountsM, ledgerM],
      ...opts,
    });
    const netWorthM = NetWorthModule.registerAsync({
      imports: [ledgerM],
      ...opts,
    });
    const goalsM = GoalsModule.registerAsync({ imports: [netWorthM], ...opts });
    const app = await NestFactory.createApplicationContext(
      {
        module: class TestRoot {},
        imports: [
          StubMessaging,
          accountsM,
          ledgerM,
          InsightsModule.register({ imports: [ledgerM] }),
          ExportsModule.registerAsync({
            imports: [accountsM, ledgerM, billsM, netWorthM, goalsM],
            useFactory: () => ({ authenticate: async () => A }),
          }),
        ],
      },
      { logger: false },
    );
    closeApp = () => app.close();
    ledger = app.get(LedgerService);
    insights = app.get(InsightsService);
    exports = app.get(ExportsService);

    for (const t of [A, B]) {
      const categories = new Map(
        (await ledger.categories(t)).map((c) => [c.systemKey, c.id]),
      );
      const accounts = app.get(AccountsService);
      const make = (name: string) =>
        accounts.create(t, { name, type: 'bank', currency: 'ILS' });
      const [main, card] = [await make('=Main'), await make('Card')];
      const base = {
        householdId: t.householdId,
        accountId: main.id,
        currency: 'ILS',
      };
      await db.transaction.createMany({
        data: [
          ...generateTransactions().map((r, i) => ({
            ...base,
            date: new Date(r.date),
            amount: r.amount.toFixed(2),
            description: r.description,
            categoryId: categories.get(r.category)!,
            dedupeKey: `seed-${i}`,
          })),
          ...[
            ['2026-03-31', -0.1],
            ['2026-04-01', 0.2],
            ['2026-12-31', -0.3],
            ['2025-12-31', -1000],
            ['2027-01-01', 1000],
          ].map(([date, amount], i) => ({
            ...base,
            date: new Date(date as string),
            amount: String(amount),
            description: '-uncategorized, "demo"',
            dedupeKey: `edge-${i}`,
          })),
          {
            ...base,
            date: new Date('2026-05-10'),
            amount: '-3000',
            description: 'Card payment',
            kind: 'transfer' as const,
            counterpartAccountId: card.id,
            dedupeKey: 'transfer',
          },
        ],
      });
    }
  }, 180_000);

  afterAll(async () => {
    await closeApp?.();
    await db?.$disconnect();
    await pg?.stop();
  });

  const file = async (filter = {}) => {
    let text = '';
    for await (const part of await exports.csv(A, 'transactions', 'en', filter))
      text += part;
    const [, ...lines] = text.trimEnd().split('\r\n');
    return lines;
  };
  /** Our own small reader, so the test does not trust the writer. */
  const read = (line: string) =>
    [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) =>
      (m[1] ?? m[2] ?? '').replaceAll('""', '"'),
    );

  it('the twelve months of the year are the twelve months of the dashboard, and add up', async () => {
    const year = await insights.yearSummary(A, 2026, '2027-06-01');
    expect(year.transfersLeftOut).toBe(1);
    for (const m of year.months) {
      const { income, expense, net } = await insights.monthSummary(A, m.month);
      expect(m).toEqual({ month: m.month, income, expense, net });
    }
    const [sql] = await db.$queryRaw<{ net: string }[]>`
      SELECT SUM("amount")::text AS net FROM "Transaction"
      WHERE "householdId" = ${A.householdId} AND "kind" = 'regular'
        AND "date" BETWEEN '2026-01-01' AND '2026-12-31'`;
    expect(year.net).toBe(Number(sql!.net));
    expect(sum(year.months.map((m) => m.net))).toBe(year.net);
    expect(
      sum(
        year.byCategory.map((c) => (c.kind === 'income' ? c.total : -c.total)),
      ),
    ).toBe(year.net);
    expect(year.previous).toEqual({ income: 0, expense: 1000, net: -1000 });
  });

  it('the export has every row once, and adds up to the dashboard', async () => {
    const filter = { from: '2026-01-01', to: '2026-12-31' };
    const rows = (await file(filter)).map(read);
    expect(rows).toHaveLength(
      await db.transaction.count({
        where: {
          ...A,
          date: { gte: new Date(filter.from), lte: new Date(filter.to) },
        },
      }),
    );
    expect(rows.length).toBeGreaterThan(200); // more than one page
    const amounts = (kind: string) =>
      rows.filter((r) => r[7] === kind).map((r) => Number(r[4]));
    const year = await insights.yearSummary(A, 2026, '2027-06-01');
    expect(sum(amounts('Regular'))).toBe(year.net);
    expect(amounts('Transfer')).toEqual([-3000]);
  });

  it('follows the filters, and disarms formulas in names and texts', async () => {
    const [only, ...more] = await file({
      from: '2026-03-31',
      to: '2026-03-31',
      text: 'uncategorized',
    });
    expect(more).toEqual([]);
    expect(read(only!)).toEqual([
      '2026-03-31',
      "'=Main",
      '\'-uncategorized, "demo"',
      '',
      '-0.1',
      'ILS',
      'Uncategorized',
      'Regular',
      '',
      'Imported',
      '',
    ]);
    await expect(file({ from: 'x' })).rejects.toMatchObject({
      extensions: { code: 'INVALID_FILTER' },
    });
  });
});
