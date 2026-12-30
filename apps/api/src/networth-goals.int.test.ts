// Balances, net worth and goals against real Postgres: the SQL, the references and the checks.
import 'reflect-metadata';
import { AccountsModule, AccountsService } from '@hl/accounts/server';
import { createPrismaClient, type PrismaClient } from '@hl/db';
import { GoalsModule, GoalsService } from '@hl/goals/server';
import { BalancesService, LedgerModule } from '@hl/ledger/server';
import { MessagingService } from '@hl/messaging/server';
import { NetWorthModule, NetWorthService } from '@hl/networth/server';
import { RealtimeService } from '@hl/realtime/server';
import { Global, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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

const code = (c: string) => ({ extensions: { code: c } });

describe('net worth and goals (real Postgres)', () => {
  let pg: StartedPostgreSqlContainer;
  let db: PrismaClient;
  let accounts: AccountsService;
  let balances: BalancesService;
  let netWorth: NetWorthService;
  let goals: GoalsService;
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
    const netWorthM = NetWorthModule.registerAsync({
      imports: [ledgerM],
      ...opts,
    });
    const app = await NestFactory.createApplicationContext(
      {
        module: class TestRoot {},
        imports: [
          StubMessaging,
          accountsM,
          ledgerM,
          netWorthM,
          GoalsModule.registerAsync({ imports: [netWorthM], ...opts }),
        ],
      },
      { logger: false },
    );
    closeApp = () => app.close();
    accounts = app.get(AccountsService);
    balances = app.get(BalancesService);
    netWorth = app.get(NetWorthService);
    goals = app.get(GoalsService);
  });

  afterAll(async () => {
    await closeApp?.();
    await db?.$disconnect();
    await pg?.stop();
  });

  /** A household of its own per test, with a bank account and a card. */
  const household = async () => {
    const t = { householdId: `hh-${randomUUID()}` };
    const make = (type: string) =>
      accounts.create(t, { name: type, type, currency: 'ILS' });
    const [bank, card] = [await make('bank'), await make('card')];
    const add = (
      accountId: string,
      date: string,
      amount: number,
      over: object = {},
    ) =>
      db.transaction.create({
        data: {
          householdId: t.householdId,
          accountId,
          date: new Date(date),
          amount: amount.toFixed(2),
          currency: 'ILS',
          description: 'demo',
          dedupeKey: randomUUID(),
          ...over,
        },
      });
    const on = async (day: string) =>
      Object.fromEntries(
        (await balances.on(t, [day])).map((b) => [b.accountId, b.balance]),
      );
    return { t, bank, card, add, on };
  };

  it('adds later rows to the opening balance, to the cent, day by day', async () => {
    const { t, bank, card, add, on } = await household();
    await accounts.setOpening(t, bank.id, {
      balance: 1000.1,
      date: '2026-01-31',
    });
    await add(bank.id, '2026-01-31', -999); // already in the opening balance
    await add(bank.id, '2026-02-01', -0.2);
    await add(bank.id, '2026-02-28', 50.05);
    await add(bank.id, '2026-03-01', 7);
    await add(card.id, '2026-02-10', -5); // no opening balance: no balance
    expect(await on('2026-01-30')).toEqual({});
    expect(await on('2026-01-31')).toEqual({ [bank.id]: 1000.1 });
    expect(await on('2026-02-27')).toEqual({ [bank.id]: 999.9 });
    expect(await on('2026-02-28')).toEqual({ [bank.id]: 1049.95 });
    const all = await balances.on(t, ['2026-01-31', '2026-02-28']);
    expect(all.map((b) => b.day).sort()).toEqual(['2026-01-31', '2026-02-28']);
  });

  it('a card payment lowers the debt once, whether or not the card side was imported', async () => {
    const { t, bank, card, add, on } = await household();
    for (const { id } of [bank, card])
      await accounts.setOpening(t, id, { balance: 0, date: '2025-12-31' });
    await add(card.id, '2026-01-05', -300);
    const transfer = { kind: 'transfer' };
    // Seen only in the bank.
    await add(bank.id, '2026-02-10', -300, {
      ...transfer,
      counterpartAccountId: card.id,
    });
    expect(await on('2026-02-28')).toEqual({ [bank.id]: -300, [card.id]: 0 });
    // Seen in both, and paired.
    await add(card.id, '2026-02-20', -80);
    const pair = { ...transfer, transferPairId: randomUUID() };
    await add(bank.id, '2026-03-10', -80, {
      ...pair,
      counterpartAccountId: card.id,
    });
    await add(card.id, '2026-03-11', 80, {
      ...pair,
      counterpartAccountId: bank.id,
    });
    expect(await on('2026-03-31')).toEqual({ [bank.id]: -380, [card.id]: 0 });
  });

  it('a check is kept per day, and its difference follows later corrections', async () => {
    const { t, bank, add } = await household();
    const check = { accountId: bank.id, date: '2026-02-10', balance: 90 };
    await expect(balances.check(t, check)).rejects.toMatchObject(
      code('NO_OPENING_BALANCE'),
    );
    await accounts.setOpening(t, bank.id, {
      balance: 100,
      date: '2026-01-31',
    });
    expect((await balances.check(t, check)).difference).toBe(-10);
    expect(
      (await balances.check(t, { ...check, balance: 95 })).difference,
    ).toBe(-5);
    expect(await db.balanceCheck.count({ where: t })).toBe(1);
    await balances.check(t, { ...check, date: '2026-02-01', balance: 1 });
    await add(bank.id, '2026-02-05', -5); // the missing row turns up
    const [row] = await balances.list(t, '2026-02-28');
    expect(row).toMatchObject({
      balance: 95,
      lastCheck: { date: '2026-02-10', balance: 95, difference: 0 },
    });
    await expect(
      balances.check({ householdId: 'other' }, check),
    ).rejects.toMatchObject(code('ACCOUNT_NOT_FOUND'));
  });

  it('keeps households apart, and gives each only its own history', async () => {
    const [a, b] = [await household(), await household()];
    for (const { t, bank } of [a, b])
      await accounts.setOpening(t, bank.id, {
        balance: 100,
        date: '2026-01-31',
      });
    await netWorth.create(
      a.t,
      { kind: 'vehicle', name: 'Car' },
      { date: '2026-02-15', value: 50_000.5 },
    );
    const points = (t: typeof a.t) => netWorth.history(t, '2026-01', '2026-02');
    expect((await points(a.t)).map((p) => p.net)).toEqual([100, 50_100.5]);
    expect((await points(b.t)).map((p) => p.net)).toEqual([100, 100]);
  });

  it('a value for the same day replaces the first; closing keeps the past', async () => {
    const { t } = await household();
    const { id } = await netWorth.create(
      t,
      { kind: 'loan', name: 'Loan' },
      { date: '2026-01-31', value: 900 },
    );
    const again = await netWorth.recordValuation(t, id, {
      date: '2026-01-31',
      value: 800.4,
    });
    expect(again.valuations).toEqual([{ date: '2026-01-31', value: 800.4 }]);
    await netWorth.close(t, id, '2026-03-10');
    expect(await netWorth.history(t, '2025-12', '2026-03')).toEqual([
      { month: '2026-01', assets: 0, debts: 800.4, net: -800.4 },
      { month: '2026-02', assets: 0, debts: 800.4, net: -800.4 },
      { month: '2026-03', assets: 0, debts: 0, net: 0 },
    ]);
  });

  it('a goal goes back to its own contributions when what it followed is deleted', async () => {
    const { t, bank, card } = await household();
    const today = new Date().toISOString().slice(0, 10);
    const { id: holdingId } = await netWorth.create(
      t,
      { kind: 'savings', name: 'Plan' },
      { date: today, value: 700 },
    );
    const input = { name: 'Fund', target: 1000 };
    const fund = await goals.create(t, input);
    await goals.addContribution(t, fund.id, today, 12.5);
    const saved = async () => (await goals.list(t))[0]!.saved;

    await goals.update(t, fund.id, { ...input, linkedHoldingId: holdingId });
    expect(await saved()).toBe(700);
    await netWorth.delete(t, holdingId);
    expect(await db.valuation.count({ where: t })).toBe(0);
    expect(await saved()).toBe(12.5);

    await accounts.setOpening(t, bank.id, { balance: 40, date: today });
    await balances.check(t, { accountId: bank.id, date: today, balance: 40 });
    await goals.update(t, fund.id, { ...input, linkedAccountId: bank.id });
    expect(await saved()).toBe(40);
    await accounts.delete(t, bank.id);
    expect(await db.balanceCheck.count({ where: t })).toBe(0);
    expect(await saved()).toBe(12.5);

    const foreign = (await household()).bank.id;
    await expect(
      goals.create(t, { ...input, linkedAccountId: foreign }),
    ).rejects.toMatchObject(code('ACCOUNT_NOT_FOUND'));
    await goals.update(t, fund.id, { ...input, linkedAccountId: card.id });
    expect(await saved()).toBeNull(); // no opening balance yet
    await goals.delete(t, fund.id);
    expect(await db.goalContribution.count({ where: t })).toBe(0);
  });

  it('the database itself refuses what makes no sense', async () => {
    const { t, bank } = await household();
    const { id: holdingId } = await netWorth.create(
      t,
      { kind: 'savings', name: 'Plan' },
      { date: '2026-01-01', value: 1 },
    );
    const goal = { ...t, name: 'x' };
    const refused = [
      () =>
        db.account.update({
          where: { id: bank.id },
          data: { openingBalance: 5 },
        }),
      () =>
        db.valuation.create({
          data: { ...t, holdingId, date: new Date('2026-02-01'), value: -1 },
        }),
      () => db.goal.create({ data: { ...goal, target: 0 } }),
      () =>
        db.goal.create({
          data: {
            ...goal,
            target: 1,
            linkedAccountId: bank.id,
            linkedHoldingId: holdingId,
          },
        }),
    ];
    for (const write of refused) await expect(write()).rejects.toThrow(/check/);
  });
});
