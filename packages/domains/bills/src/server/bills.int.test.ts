import { AccountsModule, AccountsService } from '@hl/accounts/server';
import { createPrismaClient, inTransaction, type PrismaClient } from '@hl/db';
import { LedgerModule, LedgerService } from '@hl/ledger/server';
import { MessagingService } from '@hl/messaging/server';
import { assertTenantIsolation } from '@hl/tenancy/server';
import { Global, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { shiftDays } from '../shared/index.js';
import { BillsModule } from './bills.module.js';
import { BillsRepository } from './bills.repository.js';
import { BillsService, type BillInput } from './bills.service.js';

const publish = vi.fn(async () => {});
@Global()
@Module({
  providers: [{ provide: MessagingService, useValue: { publish } }],
  exports: [MessagingService],
})
class FakeMessaging {}

const day = (n: number) => shiftDays(new Date().toISOString().slice(0, 10), n);

describe('bills (real Postgres via testcontainers)', () => {
  let pg: StartedPostgreSqlContainer;
  let db: PrismaClient;
  let bills: BillsService;
  let ledger: LedgerService;
  let accounts: AccountsService;
  let closeApp: () => Promise<void>;
  let n = 0;

  beforeAll(async () => {
    pg = await new PostgreSqlContainer('postgres:18-alpine').start();
    const databaseUrl = pg.getConnectionUri();
    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: new URL('../../../../db', import.meta.url),
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'pipe',
    });
    db = createPrismaClient(databaseUrl);
    const useFactory = () => ({ databaseUrl });
    const accountsModule = AccountsModule.registerAsync({ useFactory });
    const ledgerModule = LedgerModule.registerAsync({
      imports: [accountsModule],
      useFactory,
    });
    @Module({
      imports: [
        FakeMessaging,
        accountsModule,
        ledgerModule,
        BillsModule.registerAsync({ imports: [ledgerModule], useFactory }),
      ],
    })
    class App {}
    const app = await NestFactory.createApplicationContext(App, {
      logger: false,
    });
    closeApp = () => app.close();
    bills = app.get(BillsService);
    ledger = app.get(LedgerService);
    accounts = app.get(AccountsService);
  }, 180_000);

  afterAll(async () => {
    await closeApp?.();
    await db?.$disconnect();
    await pg?.stop();
  });

  /** A household of its own per test, with one account. */
  const household = async () => {
    const tenant = { householdId: `hh-${n++}` };
    const { id } = await accounts.create(tenant, {
      name: 'Bank',
      type: 'bank',
      currency: 'ILS',
    });
    const add = (amount: number, date: string, over = {}) =>
      ledger.insertMany(tenant, [
        {
          accountId: id,
          amount,
          date,
          currency: 'ILS',
          description: 'Power Co',
          dedupeKey: `k${n++}`,
          ...over,
        },
      ]);
    const occurrences = () => bills.occurrences(tenant, day(-100), day(100));
    return { tenant, accountId: id, add, occurrences };
  };
  /** Due once, three days ago. */
  const once = (over: Partial<BillInput> = {}): BillInput => ({
    name: 'Power',
    expectedAmount: 250.1,
    startsOn: day(-3),
    endsOn: day(-3),
    ...over,
  });

  it('a rollback makes the bill due again, in the same database transaction', async () => {
    const h = await household();
    await h.add(-250.1, day(-2), { importJobId: 'job-1' });
    await bills.create(h.tenant, once());
    expect(await h.occurrences()).toMatchObject([{ status: 'paid' }]);

    await expect(
      inTransaction(db, async () => {
        await ledger.deleteByImportJob(h.tenant, 'job-1');
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await h.occurrences()).toMatchObject([{ status: 'paid' }]);

    await ledger.deleteByImportJob(h.tenant, 'job-1');
    expect(await h.occurrences()).toMatchObject([
      { status: 'due', transactionId: null },
    ]);
    // Importing the file again pays it again.
    await h.add(-250.1, day(-2), { importJobId: 'job-2' });
    await bills.onLedgerChanged(h.tenant);
    expect(await h.occurrences()).toMatchObject([{ status: 'paid' }]);
  });

  it('two similar charges never pay one bill, nor one charge two, however many workers run', async () => {
    const h = await household();
    await bills.create(h.tenant, once());
    await bills.create(h.tenant, once({ name: 'Twin' }));
    for (const d of [-4, -3, -2]) await h.add(-250.1, day(d));
    await Promise.all(
      Array.from({ length: 6 }, () => bills.matchDue(h.tenant)),
    );
    const paidBy = (await h.occurrences()).map((o) => o.transactionId);
    expect(paidBy).toHaveLength(2);
    expect(paidBy).not.toContain(null);
    expect(new Set(paidBy).size).toBe(2);
  });

  it('planning at the same time, and while the schedule changes, gives one per month', async () => {
    const h = await household();
    const monthly = {
      ...once({ endsOn: null }),
      startsOn: '2024-01-10',
      name: 'Rent',
    };
    const bill = await bills.create(h.tenant, monthly);
    await db.billOccurrence.deleteMany({ where: { billId: bill.id } });
    await Promise.all([
      bills.extendAll(),
      bills.update(h.tenant, bill.id, { ...monthly, startsOn: '2024-01-20' }),
      bills.extendAll(),
      bills.extendAll(),
    ]);
    const due = (await h.occurrences()).map((o) => o.dueDate);
    expect(due.length).toBeGreaterThanOrEqual(3);
    expect(due.every((d) => d.endsWith('-20'))).toBe(true);
    expect(new Set(due).size).toBe(due.length);
  });

  it('a payment that is gone or taken cannot be matched', async () => {
    const h = await household();
    await bills.create(h.tenant, once());
    await bills.create(h.tenant, once({ name: 'Other', expectedAmount: 9 }));
    await h.add(-250.1, day(-3));
    await bills.matchDue(h.tenant);
    const all = await h.occurrences();
    const paid = all.find((o) => o.transactionId)!;
    const due = all.find((o) => !o.transactionId)!;
    await expect(
      bills.match(h.tenant, due.id, paid.transactionId),
    ).rejects.toMatchObject({
      extensions: { code: 'TRANSACTION_ALREADY_MATCHED' },
    });
    const repo = (bills as unknown as { repo: BillsRepository }).repo;
    expect(
      await repo.match(h.tenant.householdId, due.id, 'deleted-just-now'),
    ).toBe('gone');
    // Settled meanwhile: the automatic match leaves it.
    await bills.skip(h.tenant, due.id);
    await h.add(-9, day(-3));
    expect(await bills.matchDue(h.tenant)).toBe(0);
  });

  it('remembers what was refused, and finds rows to choose from', async () => {
    const h = await household();
    await h.add(-250.1, day(-3));
    await h.add(-240, day(5));
    await bills.create(h.tenant, once());
    const [o] = await h.occurrences();
    await bills.reopen(h.tenant, o!.id);
    expect(await bills.matchDue(h.tenant)).toBe(0);
    expect(
      (await bills.candidates(h.tenant, o!.id)).map((r) => r.amount),
    ).toEqual([-250.1, -240]);
  });

  it('gives the payment its category; losing the category or the account keeps the bill', async () => {
    const h = await household();
    const category = await ledger.createCategory(h.tenant, {
      name: 'Power',
      kind: 'expense',
      color: '#112233',
    });
    const empty = await accounts.create(h.tenant, {
      name: 'Old',
      type: 'bank',
      currency: 'ILS',
    });
    await h.add(-250.1, day(-3));
    await bills.create(h.tenant, once({ categoryId: category.id }));
    const { edges } = await ledger.transactions(h.tenant);
    expect(edges[0]!.node.categoryId).toBe(category.id);
    await bills.create(h.tenant, once({ name: 'Old', accountId: empty.id }));

    await ledger.deleteCategory(h.tenant, category.id);
    await accounts.delete(h.tenant, empty.id);
    expect(await bills.list(h.tenant)).toMatchObject([
      { name: 'Old', accountId: null },
      { name: 'Power', categoryId: null },
    ]);
  });

  it('the database refuses values and states that make no sense', async () => {
    const h = await household();
    const bill = await bills.create(h.tenant, once());
    const [o] = await h.occurrences();
    await h.add(-1, day(-3));
    const { edges } = await ledger.transactions(h.tenant);
    await expect(
      db.bill.update({ where: { id: bill.id }, data: { expectedAmount: 0 } }),
    ).rejects.toThrow('Bill_values_check');
    await expect(
      db.billOccurrence.update({
        where: { id: o!.id },
        data: { closedAs: 'paid', transactionId: edges[0]!.node.id },
      }),
    ).rejects.toThrow('BillOccurrence_one_state_check');
  });

  it('isolates households', async () => {
    const [a, b] = [await household(), await household()];
    await assertTenantIsolation({
      tenants: [a.tenant, b.tenant],
      seed: async (t) => void (await bills.create(t, once())),
      list: async (t) =>
        (await bills.occurrences(t, day(-100), day(100))).map(() => ({
          householdId: t.householdId,
        })),
    });
    const [bill] = await bills.list(a.tenant);
    const [o] = await a.occurrences();
    for (const call of [
      () => bills.update(b.tenant, bill!.id, once()),
      () => bills.delete(b.tenant, bill!.id),
      () => bills.match(b.tenant, o!.id, null),
      () => bills.skip(b.tenant, o!.id),
      () => bills.reopen(b.tenant, o!.id),
      () => bills.candidates(b.tenant, o!.id),
    ])
      await expect(call()).rejects.toMatchObject({
        extensions: { code: 'BILL_NOT_FOUND' },
      });
    await bills.dismissSuggestion(a.tenant, 'f'.repeat(64));
    await bills.dismissSuggestion(a.tenant, 'f'.repeat(64)); // twice is fine
    expect(
      await db.dismissedBillSuggestion.findMany({
        select: { householdId: true },
      }),
    ).toEqual([{ householdId: a.tenant.householdId }]);
  });
});
