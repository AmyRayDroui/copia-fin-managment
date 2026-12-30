import {
  AccountsModule,
  AccountsService,
  type AccountView,
} from '@hl/accounts/server';
import { createPrismaClient, type PrismaClient } from '@hl/db';
import type { MessagingService } from '@hl/messaging/server';
import { assertTenantIsolation } from '@hl/tenancy/server';
import { NestFactory } from '@nestjs/core';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SYSTEM_CATEGORIES } from '../shared/index.js';
import { LedgerService } from './ledger.service.js';
import { PrismaBalancesRepository } from './prisma-balances.repository.js';
import { PrismaLedgerRepository } from './prisma-ledger.repository.js';
import { PrismaSuggestionsRepository } from './prisma-suggestions.repository.js';
import { SuggestionsService } from './suggestions.service.js';

describe('ledger (real Postgres via testcontainers)', () => {
  let pg: StartedPostgreSqlContainer;
  let db: PrismaClient;
  let ledger: LedgerService;
  let accounts: AccountsService;
  let closeApp: () => Promise<void>;
  const publish = vi.fn(async () => {});
  const A = { householdId: 'hh-a' };
  const B = { householdId: 'hh-b' };
  let accA: AccountView;
  let accB: AccountView;

  beforeAll(async () => {
    pg = await new PostgreSqlContainer('postgres:18-alpine').start();
    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: new URL('../../../../db', import.meta.url),
      env: { ...process.env, DATABASE_URL: pg.getConnectionUri() },
      stdio: 'pipe',
    });
    db = createPrismaClient(pg.getConnectionUri());
    const app = await NestFactory.createApplicationContext(
      AccountsModule.registerAsync({
        useFactory: () => ({ databaseUrl: pg.getConnectionUri() }),
      }),
      { logger: false },
    );
    closeApp = () => app.close();
    accounts = app.get(AccountsService);
    ledger = new LedgerService(new PrismaLedgerRepository(db), accounts, {
      publish,
    } as unknown as MessagingService);
    const acc = { name: 'Main', type: 'bank', currency: 'ILS' };
    accA = await accounts.create(A, acc);
    accB = await accounts.create(B, acc);
  }, 180_000);

  afterAll(async () => {
    await closeApp?.();
    await db?.$disconnect();
    await pg?.stop();
  });

  const row = (n: number, over = {}) => ({
    accountId: accA.id,
    date: '2026-03-10',
    amount: -n,
    currency: 'ILS',
    description: `Row ${n}`,
    dedupeKey: `k${n}`,
    ...over,
  });

  it('creates system categories once per household, even when racing', async () => {
    await Promise.all(Array.from({ length: 8 }, () => ledger.categories(A)));
    expect(await db.category.count({ where: { householdId: 'hh-a' } })).toBe(
      SYSTEM_CATEGORIES.length,
    );
    expect(await db.category.count({ where: { householdId: 'hh-b' } })).toBe(0);
  });

  it('stores NUMERIC(14,2) and reads it back as 2-decimal numbers', async () => {
    await ledger.insertMany(A, [row(1, { amount: -1234.56, dedupeKey: 'm1' })]);
    const [{ data_type, numeric_precision, numeric_scale }] =
      await db.$queryRaw<
        {
          data_type: string;
          numeric_precision: number;
          numeric_scale: number;
        }[]
      >`SELECT data_type, numeric_precision, numeric_scale FROM information_schema.columns
      WHERE table_name = 'Transaction' AND column_name = 'amount'`;
    expect([data_type, numeric_precision, numeric_scale]).toEqual([
      'numeric',
      14,
      2,
    ]);
    const { edges } = await ledger.transactions(A, { text: 'Row 1' });
    expect(edges.find((e) => e.node.description === 'Row 1')!.node.amount).toBe(
      -1234.56,
    );
  });

  it("deleteByImportJob removes only that job's rows in the household", async () => {
    await ledger.insertMany(A, [
      row(900, { importJobId: 'job-x' }),
      row(901, { importJobId: 'job-x' }),
      row(902, { importJobId: 'job-y' }),
    ]);
    expect(await ledger.deleteByImportJob(B, 'job-x')).toBe(0);
    expect(await ledger.deleteByImportJob(A, 'job-x')).toBe(2);
    expect(
      await db.transaction.count({ where: { importJobId: 'job-y' } }),
    ).toBe(1);
  });

  it('pairs and unpairs transfers, and a rollback leaves no half pair', async () => {
    const card = await accounts.create(A, {
      name: 'Transfer card',
      type: 'card',
      currency: 'ILS',
    });
    const add = async (n: number, over: object) => {
      await ledger.insertMany(A, [row(n, over)]);
      return (await db.transaction.findFirstOrThrow({
        where: { dedupeKey: `k${n}` },
      }))!.id;
    };
    const bank = await add(950, { amount: -77.7, importJobId: 'job-bank' });
    const side = await add(951, { amount: 77.7, accountId: card.id });
    const spare = await add(952, { amount: 77.7, accountId: card.id });
    const read = (id: string) =>
      db.transaction.findUniqueOrThrow({
        where: { id },
        select: {
          kind: true,
          transferPairId: true,
          counterpartAccountId: true,
        },
      });

    expect(
      (await ledger.transferCandidates(A, bank)).map((t) => t.id).sort(),
    ).toEqual([side, spare].sort());
    expect(await ledger.transferCandidates(A, side)).toHaveLength(1);

    // Two people pick a different other side at the same moment: one wins, nothing is half done.
    const race = await Promise.allSettled(
      [side, spare].map((pairWithId) =>
        ledger.markTransfer(A, bank, { pairWithId }),
      ),
    );
    expect(race.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    const won = race[0]!.status === 'fulfilled' ? side : spare;
    const pair = await read(bank);
    expect(pair).toMatchObject({
      kind: 'transfer',
      counterpartAccountId: card.id,
    });
    expect(await read(won)).toEqual({
      ...pair,
      counterpartAccountId: accA.id,
    });

    // Both sides unmarked at once: no deadlock, both regular.
    await Promise.all([bank, won].map((id) => ledger.unmarkTransfer(A, id)));
    const regular = {
      kind: 'regular',
      transferPairId: null,
      counterpartAccountId: null,
    };
    expect([await read(bank), await read(won)]).toEqual([regular, regular]);

    await ledger.markTransfer(A, bank, { pairWithId: won });
    expect(await ledger.deleteByImportJob(A, 'job-bank')).toBe(1);
    expect(await read(won)).toEqual({
      kind: 'transfer',
      transferPairId: null,
      counterpartAccountId: accA.id,
    });

    // The database refuses what the service would never write.
    await expect(
      db.transaction.update({
        where: { id: won },
        data: { kind: 'regular' },
      }),
    ).rejects.toThrow('Transaction_transfer_fields_check');
    await expect(
      db.transaction.updateMany({
        where: { id: { in: [side, spare] } },
        data: { kind: 'transfer', transferPairId: 'same-account-twice' },
      }),
    ).rejects.toThrow();
  });

  it('a row typed in by hand: no import can collide with it, and only it can be deleted', async () => {
    const input = {
      accountId: accA.id,
      date: '2026-03-10',
      amount: -960.4,
      description: 'Row 960',
    };
    const manual = await ledger.createTransaction(A, input);
    expect(manual).toMatchObject({ ...input, origin: 'manual' });
    expect(await ledger.insertMany(A, [row(960, { amount: -960.4 })])).toBe(1);
    const imported = await db.transaction.findFirstOrThrow({
      where: { dedupeKey: 'k960' },
    });
    await expect(
      ledger.deleteTransaction(A, imported.id),
    ).rejects.toMatchObject({ extensions: { code: 'TRANSACTION_IMPORTED' } });
    expect(
      await ledger.updateManualTransaction(A, manual.id, {
        date: '2026-03-31',
        amount: 0.1,
      }),
    ).toMatchObject({ date: '2026-03-31', amount: 0.1 });

    const card = await accounts.create(A, {
      name: 'Manual card',
      type: 'card',
      currency: 'ILS',
    });
    const other = await ledger.createTransaction(A, {
      ...input,
      accountId: card.id,
      amount: -0.1,
    });
    await ledger.markTransfer(A, manual.id, { pairWithId: other.id });
    expect(await ledger.deleteTransaction(A, manual.id)).toBe(true);
    expect(
      await db.transaction.findUniqueOrThrow({ where: { id: other.id } }),
    ).toMatchObject({ kind: 'transfer', transferPairId: null });
    await ledger.deleteTransaction(A, other.id);
    expect(await db.transaction.count({ where: { origin: 'manual' } })).toBe(0);
  });

  it('suggests pairs and card payments, nothing that only comes close, and only once', async () => {
    const S = { householdId: 'hh-suggest' };
    const suggestions = new SuggestionsService(
      new PrismaSuggestionsRepository(db),
      ledger,
    );
    const account = async (name: string, type: string) =>
      (await accounts.create(S, { name, type, currency: 'ILS' })).id;
    const bank = await account('Bank', 'bank');
    const save = await account('Savings', 'bank');
    const card = await account('Card', 'card');
    let n = 0;
    const tx = (accountId: string, date: string, amount: number, over = {}) =>
      row(0, { accountId, date, amount, dedupeKey: `s${n++}`, ...over });
    await ledger.insertMany(S, [
      tx(bank, '2026-05-10', -500, { description: 'To savings' }),
      tx(save, '2026-05-14', 500), // four days: a pair
      tx(bank, '2026-05-10', -700),
      tx(save, '2026-05-15', 700), // five days: too far
      tx(bank, '2026-05-10', -800),
      tx(save, '2026-05-10', -800), // same sign
      tx(bank, '2026-05-10', -900),
      tx(bank, '2026-05-10', 900), // same account
      tx(bank, '2026-05-10', -300.3, { description: 'Card payment' }),
      tx(card, '2026-04-20', -100.1, { importJobId: 'card-may' }),
      tx(card, '2026-04-02', -250.2, { importJobId: 'card-may' }),
      tx(card, '2026-04-25', 50, { importJobId: 'card-may' }),
    ]);
    // The same amounts in another household are nobody's business.
    await ledger.insertMany(B, [
      row(0, {
        accountId: accB.id,
        amount: 700,
        date: '2026-05-10',
        dedupeKey: 'sb',
      }),
    ]);
    const list = await suggestions.list(S);
    expect(
      list.map((s) => [
        s.kind,
        s.transactions.map((t) => t.amount),
        s.counterpartAccountId,
        s.chargeCount,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ['transfer_pair', [-500, 500], save, null],
        ['card_settlement', [-300.3], card, 3],
      ]),
    );
    expect(list).toHaveLength(2);
    const pair = list.find((s) => s.kind === 'transfer_pair')!;
    const payment = list.find((s) => s.kind === 'card_settlement')!;

    await expect(suggestions.accept(B, pair.id)).rejects.toMatchObject({
      extensions: { code: 'SUGGESTION_NOT_FOUND' },
    });
    await suggestions.accept(S, payment.id);
    await suggestions.dismiss(S, pair.id);
    await suggestions.dismiss(S, pair.id);
    expect(await suggestions.list(S)).toEqual([]);
    expect(
      await db.transaction.findUniqueOrThrow({
        where: { id: payment.transactions[0]!.id },
      }),
    ).toMatchObject({ kind: 'transfer', counterpartAccountId: card });

    // A side that a rule already marked can still find its other side, in that account only.
    const [toSave, toCard] = await Promise.all(
      [save, card].map((counterpartAccountId, i) =>
        ledger
          .insertMany(S, [
            tx(bank, '2026-06-10', -(1000 + i), {
              kind: 'transfer',
              counterpartAccountId,
            }),
            tx(save, '2026-06-10', 1000 + i),
          ])
          .then(() => counterpartAccountId),
      ),
    );
    expect(toSave).not.toBe(toCard);
    expect(
      (await suggestions.list(S)).map((s) => s.transactions[0]!.amount),
    ).toEqual([-1000]);
  });

  it('insertMany: ON CONFLICT DO NOTHING on (accountId, dedupeKey), returns the inserted count', async () => {
    const rows = [row(100), row(101), row(102)];
    expect(await ledger.insertMany(A, rows)).toBe(3);
    expect(await ledger.insertMany(A, rows)).toBe(0);
    // overlapping batch: only the new row lands; a duplicate inside one batch counts once
    expect(await ledger.insertMany(A, [row(101), row(103), row(103)])).toBe(1);
    // the same dedupeKey is fine on another account
    const other = await accounts.create(A, {
      name: 'Card',
      type: 'card',
      currency: 'ILS',
    });
    expect(
      await ledger.insertMany(A, [row(100, { accountId: other.id })]),
    ).toBe(1);
    expect(publish).toHaveBeenCalledWith('ledger.transactions.changed', {
      householdId: 'hh-a',
      count: 3,
    });
  });

  it('rejects another household’s account and cross-household category ids', async () => {
    await expect(
      ledger.insertMany(A, [row(200, { accountId: accB.id })]),
    ).rejects.toMatchObject({
      extensions: { code: 'ACCOUNT_NOT_FOUND' },
    });
    const bCat = (await ledger.categories(B))[0]!;
    await expect(
      ledger.insertMany(A, [row(201, { categoryId: bCat.id })]),
    ).rejects.toMatchObject({
      extensions: { code: 'CATEGORY_NOT_FOUND' },
    });
    expect(
      await db.transaction.count({
        where: { dedupeKey: { in: ['k200', 'k201'] } },
      }),
    ).toBe(0);
  });

  it('aggregateByCategory sums NUMERIC exactly (10k x 0.10 is 1000.00, not float drift)', async () => {
    const acc = await accounts.create(A, {
      name: 'Bulk',
      type: 'cash',
      currency: 'ILS',
    });
    const groceries = (await ledger.categories(A)).find(
      (c) => c.systemKey === 'groceries',
    )!;
    const rows = Array.from({ length: 10_000 }, (_, i) =>
      row(0, {
        accountId: acc.id,
        amount: -0.1,
        dedupeKey: `b${i}`,
        categoryId: groceries.id,
        date: '2025-06-15',
      }),
    );
    for (let i = 0; i < rows.length; i += 2000)
      await ledger.insertMany(A, rows.slice(i, i + 2000));
    // an out-of-range row, an uncategorized row and income
    await ledger.insertMany(A, [
      row(0, {
        accountId: acc.id,
        amount: -0.1,
        dedupeKey: 'out',
        categoryId: groceries.id,
        date: '2025-07-01',
      }),
      row(0, {
        accountId: acc.id,
        amount: 0.3,
        dedupeKey: 'u1',
        date: '2025-06-30',
      }),
      row(0, {
        accountId: acc.id,
        amount: 0.2,
        dedupeKey: 'u2',
        date: '2025-06-01',
      }),
      row(0, {
        accountId: acc.id,
        amount: -0.4,
        dedupeKey: 'u3',
        date: '2025-06-10',
      }),
    ]);
    const totals = await ledger.aggregateByCategory(A, {
      from: '2025-06-01',
      to: '2025-06-30',
      accountId: acc.id,
    });
    expect(totals).toEqual([
      { categoryId: groceries.id, total: -1000, count: 10_000 },
      { categoryId: null, total: 0.5, count: 2 }, // uncategorized inflow (e.g. a salary)
      { categoryId: null, total: -0.4, count: 1 }, // uncategorized outflow: not netted with it
    ]);
    const [{ sql }] = await db.$queryRaw<{ sql: { toString(): string } }[]>`
      SELECT SUM(amount) AS sql FROM "Transaction" WHERE "accountId" = ${acc.id} AND "categoryId" = ${groceries.id} AND date <= '2025-06-30'`;
    expect(totals[0]!.total).toBe(Number(sql.toString()));
    // scoped to the household
    expect(
      await ledger.aggregateByCategory(B, {
        from: '2025-06-01',
        to: '2025-06-30',
      }),
    ).toEqual([]);
  });

  it('paginates with a keyset cursor and filters by date, account, category and text', async () => {
    const acc = await accounts.create(B, {
      name: 'Pg',
      type: 'bank',
      currency: 'ILS',
    });
    const cat = (await ledger.categories(B)).find(
      (c) => c.systemKey === 'dining',
    )!;
    await ledger.insertMany(
      B,
      Array.from({ length: 25 }, (_, i) =>
        row(i + 1, {
          accountId: acc.id,
          dedupeKey: `p${i}`,
          date: `2024-01-${String((i % 5) + 1).padStart(2, '0')}`,
          description: i % 2 ? 'קפה גרג' : 'Cafe Roma',
          categoryId: i < 10 ? cat.id : undefined,
        }),
      ),
    );
    const seen: string[] = [];
    let after: string | null = null;
    for (;;) {
      const page = await ledger.transactions(
        B,
        { accountId: acc.id },
        after,
        10,
      );
      seen.push(...page.edges.map((e) => e.node.id));
      after = page.pageInfo.endCursor;
      if (!page.pageInfo.hasNextPage) break;
    }
    expect(seen).toHaveLength(25);
    expect(new Set(seen).size).toBe(25);
    const days = (
      await ledger.transactions(B, { accountId: acc.id }, null, 200)
    ).edges.map((e) => e.node.date);
    expect([...days].sort().reverse()).toEqual(days);

    const f = async (filter: object) =>
      (
        await ledger.transactions(
          B,
          { accountId: acc.id, ...filter },
          null,
          200,
        )
      ).edges.length;
    expect(await f({ from: '2024-01-02', to: '2024-01-03' })).toBe(10);
    expect(await f({ categoryId: cat.id })).toBe(10);
    expect(await f({ text: 'cafe' })).toBe(13);
    expect(await f({ text: 'קפה' })).toBe(12);
  });

  it('updateTransaction / bulkCategorize work in-household only; deleting a category uncategorizes its rows', async () => {
    const mine = await ledger.createCategory(A, {
      name: 'Pets',
      kind: 'expense',
      color: '#aabbcc',
    });
    const { edges } = await ledger.transactions(A, { text: 'Row 10' }, null, 3);
    const ids = edges.map((e) => e.node.id);
    expect(await ledger.bulkCategorize(A, ids, mine.id)).toBe(ids.length);
    const bTx = (await ledger.transactions(B, {}, null, 1)).edges[0]!.node;
    expect(await ledger.bulkCategorize(A, [bTx.id], mine.id)).toBe(0);
    await expect(
      ledger.updateTransaction(A, bTx.id, { note: 'x' }),
    ).rejects.toMatchObject({
      extensions: { code: 'TRANSACTION_NOT_FOUND' },
    });
    expect(
      (await ledger.updateTransaction(A, ids[0]!, { note: 'hello' })).note,
    ).toBe('hello');
    await ledger.deleteCategory(A, mine.id);
    const after = await db.transaction.findMany({ where: { id: { in: ids } } });
    expect(after.every((t) => t.categoryId === null)).toBe(true);
  });

  it('system categories are locked', async () => {
    const sys = (await ledger.categories(A)).find(
      (c) => c.systemKey === 'salary',
    )!;
    await expect(ledger.deleteCategory(A, sys.id)).rejects.toMatchObject({
      extensions: { code: 'CATEGORY_SYSTEM_LOCKED' },
    });
    await expect(
      ledger.updateCategory(A, sys.id, { name: 'x' }),
    ).rejects.toMatchObject({
      extensions: { code: 'CATEGORY_SYSTEM_LOCKED' },
    });
  });

  describe('drafts', () => {
    const range = { from: '2027-01-01', to: '2027-01-31' };
    const draft = (n: number, over = {}) => ({
      accountId: accA.id,
      date: '2027-01-10',
      amount: -n,
      currency: 'ILS',
      description: `Trip ${n}`,
      key: `draft:l:${n}`,
      ...over,
    });
    const bank = (n: number, over = {}) =>
      row(n, {
        date: '2027-01-12',
        description: `Bank ${n}`,
        dedupeKey: `bank-${n}`,
        ...over,
      });
    const left = async (n: number) =>
      (
        await db.transaction.findMany({
          where: {
            householdId: 'hh-a',
            amount: -n,
            date: { gte: new Date(range.from) },
          },
          orderBy: { dedupeKey: 'asc' },
        })
      ).map((t) => `${t.origin} ${t.dedupeKey}`);

    it('are in no total, balance, list or suggestion', async () => {
      const suggestions = new PrismaSuggestionsRepository(db);
      const balances = new PrismaBalancesRepository(db);
      await db.account.update({
        where: { id: accA.id },
        data: { openingBalance: 0, openingDate: new Date('2027-01-01') },
      });
      const look = async () =>
        JSON.stringify([
          await ledger.aggregateByCategory(A, range),
          await ledger.aggregateByMonth(A, range),
          await ledger.transactions(A, range),
          await balances.on('hh-a', ['2027-01-31']),
          await suggestions.pairs('hh-a'),
          await suggestions.debits('hh-a'),
          await suggestions.cardDays('hh-a'),
        ]);
      const before = await look();
      await ledger.createDraft(A, draft(4001));
      expect(await left(4001)).toEqual(['draft draft:l:4001']);
      expect(await look()).toBe(before);
      expect((await ledger.drafts(A)).map((d) => d.description)).toEqual([
        'Trip 4001',
      ]);
      expect(await ledger.drafts(B)).toEqual([]);
      // Confirmed, it is an expense like any other.
      const [waiting] = await ledger.drafts(A);
      await ledger.confirmDraft(A, waiting!.id);
      expect((await ledger.aggregateByCategory(A, range))[0]).toMatchObject({
        total: -4001,
      });
    });

    it('one purchase leaves exactly one expense, whichever side comes first', async () => {
      await ledger.createDraft(A, draft(4002));
      await ledger.insertMany(A, [bank(4002)]);
      expect(await left(4002)).toEqual(['import bank-4002']);
      await ledger.insertMany(A, [bank(4003)]);
      await ledger.createDraft(A, draft(4003));
      expect(await left(4003)).toEqual(['import bank-4003']);
      // the same two again
      await ledger.insertMany(A, [bank(4002), bank(4003)]);
      await ledger.createDraft(A, draft(4002));
      await ledger.createDraft(A, draft(4003));
      expect(await left(4002)).toEqual(['import bank-4002']);
      expect(await left(4003)).toEqual(['import bank-4003']);
    });

    it('also when both arrive at the same moment', async () => {
      const numbers = Array.from({ length: 12 }, (_, i) => 4100 + i);
      await Promise.all(
        numbers.flatMap((n) => [
          ledger.createDraft(A, draft(n)),
          ledger.insertMany(A, [bank(n)]),
          ledger.createDraft(A, draft(n)),
        ]),
      );
      for (const n of numbers)
        expect(await left(n)).toEqual([`import bank-${n}`]);
    });

    it('matches the same amount within five days, one to one, its own account first', async () => {
      const other = await accounts.create(A, {
        name: 'Card',
        type: 'card',
        currency: 'ILS',
      });
      await ledger.createDraft(A, draft(4200));
      await ledger.createDraft(A, draft(4200, { key: 'second' }));
      await ledger.insertMany(A, [
        bank(4200, { dedupeKey: 'late', date: '2027-01-16' }), // six days
        bank(4200, {
          dedupeKey: 'closest',
          accountId: other.id,
          date: '2027-01-10',
        }),
        bank(4200, { dedupeKey: 'own', date: '2027-01-14' }),
      ]);
      const rows = await db.transaction.findMany({
        where: { householdId: 'hh-a', amount: -4200 },
        select: { dedupeKey: true, mergedDraftKey: true },
        orderBy: { dedupeKey: 'asc' },
      });
      expect(rows.map((r) => [r.dedupeKey, r.mergedDraftKey !== null])).toEqual(
        [
          ['closest', true],
          ['late', false],
          ['own', true],
        ],
      );
      expect(await ledger.drafts(A)).toEqual([]);
    });

    it('never merges with a transfer, a row typed in by hand, or another household', async () => {
      await ledger.insertMany(A, [bank(4300, { kind: 'transfer' })]);
      await ledger.createTransaction(A, {
        accountId: accA.id,
        date: '2027-01-10',
        amount: -4300,
        description: 'By hand',
      });
      await ledger.insertMany(B, [bank(4300, { accountId: accB.id })]);
      await ledger.createDraft(A, draft(4300));
      const [waiting] = await ledger.drafts(A);
      expect(waiting).toMatchObject({ amount: -4300 });
      await ledger.deleteTransaction(A, waiting!.id);
      expect(await ledger.drafts(A)).toEqual([]);
      await expect(
        db.transaction.updateMany({
          where: { householdId: 'hh-a', amount: -4300, kind: 'transfer' },
          data: { origin: 'draft' },
        }),
      ).rejects.toThrow(); // a draft is never a transfer: the database says so too
    });
  });

  it('isolates households (kernel harness against the real repository)', async () => {
    await assertTenantIsolation({
      tenants: [A, B],
      seed: async () => {},
      list: async (t) => {
        const ids = (await ledger.transactions(t, {}, null, 200)).edges.map(
          (e) => e.node.id,
        );
        const rows = await db.transaction.findMany({
          where: { id: { in: ids } },
          select: { householdId: true },
        });
        const cats = await ledger.categories(t);
        const catRows = await db.category.findMany({
          where: { id: { in: cats.map((c) => c.id) } },
          select: { householdId: true },
        });
        return [...rows, ...catRows];
      },
    });
  });
});
