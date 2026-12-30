import 'reflect-metadata';
import type { LedgerService, TransactionView } from '@hl/ledger/server';
import type { MessagingService } from '@hl/messaging/server';
import type { RealtimeService } from '@hl/realtime/server';
import { assertTenantIsolation } from '@hl/tenancy/server';
import { NestFactory } from '@nestjs/core';
import {
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import { printSchema } from 'graphql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BillsRepository,
  type BillData,
  type BillView,
  type MatchResult,
  type OccurrenceView,
} from './bills.repository.js';
import { BillsModule, BillsWorkerModule } from './bills.module.js';
import { BillsResolver, BillsSubscriptionsResolver } from './bills.resolver.js';
import { BillsService, type BillInput } from './bills.service.js';
import { BillsWorker } from './bills.worker.js';

type Row = Omit<OccurrenceView, 'bill'> & {
  householdId: string;
  billId: string;
};

class MemoryRepo extends BillsRepository {
  bills: (BillView & { householdId: string })[] = [];
  rows: Row[] = [];
  no: { hh: string; key: string }[] = [];
  private n = 0;
  transaction<T>(fn: () => Promise<T>) {
    return fn();
  }
  async page(after: string | null, take: number) {
    return this.bills.filter((b) => !after || b.id > after).slice(0, take);
  }
  async list(hh: string) {
    return this.bills.filter((b) => b.householdId === hh);
  }
  async lock(hh: string, id: string) {
    const found = (await this.list(hh)).find((b) => b.id === id);
    return found ? { ...found } : null;
  }
  async create(householdId: string, data: BillData) {
    const bill = { id: `b${++this.n}`, householdId, ...data };
    this.bills.push(bill);
    return bill;
  }
  async update(hh: string, id: string, data: BillData) {
    return Object.assign(
      (await this.list(hh)).find((b) => b.id === id)!,
      data,
    );
  }
  async delete(hh: string, id: string) {
    if (!(await this.lock(hh, id))) return false;
    this.bills = this.bills.filter((b) => b.id !== id);
    this.rows = this.rows.filter((r) => r.billId !== id);
    return true;
  }
  private view(r: Row): OccurrenceView {
    return { ...r, bill: this.bills.find((b) => b.id === r.billId)! };
  }
  async occurrences(
    hh: string,
    { from, to, onlyDue }: { from: string; to: string; onlyDue?: boolean },
  ) {
    return this.rows
      .filter(
        (r) =>
          r.householdId === hh &&
          r.dueDate >= from &&
          r.dueDate <= to &&
          (!onlyDue || r.status === 'due'),
      )
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .map((r) => this.view(r));
  }
  async findOccurrence(hh: string, id: string) {
    const r = this.rows.find((x) => x.id === id && x.householdId === hh);
    return r ? this.view(r) : null;
  }
  async dueDatesOf(_hh: string, billId: string) {
    return this.rows.filter((r) => r.billId === billId).map((r) => r.dueDate);
  }
  async addOccurrences(householdId: string, billId: string, dates: string[]) {
    for (const dueDate of dates)
      this.rows.push({
        id: `o${++this.n}`,
        householdId,
        billId,
        dueDate,
        status: 'due',
        transactionId: null,
        rejected: [],
      });
    return dates.length;
  }
  async deleteDue(_hh: string, billId: string) {
    this.rows = this.rows.filter(
      (r) => r.billId !== billId || r.status !== 'due',
    );
  }
  async match(
    hh: string,
    id: string,
    transactionId: string,
    { onlyDue = false } = {},
  ): Promise<MatchResult> {
    const r = this.rows.find((x) => x.id === id && x.householdId === hh);
    if (!r || (onlyDue && r.status !== 'due')) return 'gone';
    if (this.rows.some((x) => x !== r && x.transactionId === transactionId))
      return 'taken';
    Object.assign(r, { transactionId, status: 'paid' });
    return 'matched';
  }
  async close(_hh: string, id: string, as: 'paid' | 'skipped') {
    const r = this.rows.find((x) => x.id === id)!;
    Object.assign(r, { transactionId: null, status: as });
  }
  async reopen(_hh: string, id: string, reject: string | null) {
    const r = this.rows.find((x) => x.id === id)!;
    Object.assign(r, { transactionId: null, status: 'due' });
    if (reject) r.rejected.push(reject);
  }
  async matchedAmong(_hh: string, ids: string[]) {
    return this.rows.flatMap((r) =>
      r.transactionId && ids.includes(r.transactionId) ? r.transactionId : [],
    );
  }
  async dismissed(hh: string) {
    return this.no.filter((n) => n.hh === hh).map((n) => n.key);
  }
  async dismiss(hh: string, key: string) {
    this.no.push({ hh, key });
  }
}

const A = { householdId: 'hh-a' };
const B = { householdId: 'hh-b' };
const code = (c: string) => ({ extensions: { code: c } });
const input = (over: Partial<BillInput> = {}): BillInput => ({
  name: ' Rent ',
  expectedAmount: 5200,
  startsOn: '2026-05-10',
  ...over,
});
const tx = (over: Partial<TransactionView> = {}): TransactionView =>
  ({
    id: 't1',
    accountId: 'bank',
    date: '2026-05-11',
    amount: -5200,
    description: 'Demo Rentals',
    kind: 'regular',
    categoryId: null,
    ...over,
  }) as TransactionView;

const setup = (rows: TransactionView[] = []) => {
  const repo = new MemoryRepo();
  const ledger = {
    accountIds: vi.fn(async () => ['bank', 'card']),
    categories: vi.fn(async () => [{ id: 'housing' }]),
    transaction: vi.fn(async (_t: unknown, id: string) => {
      const found = rows.find((r) => r.id === id);
      if (!found)
        throw Object.assign(new Error(), code('TRANSACTION_NOT_FOUND'));
      return found;
    }),
    // Two pages, to exercise paging.
    transactions: vi.fn(
      async (
        _t: unknown,
        f: { from: string; to: string },
        after: string | null,
      ) => {
        const all = rows.filter((r) => r.date >= f.from && r.date <= f.to);
        const at = after ? Number(after) : 0;
        return {
          edges: all.slice(at, at + 1).map((node) => ({ node })),
          pageInfo: {
            hasNextPage: at + 1 < all.length,
            endCursor: String(at + 1),
          },
        };
      },
    ),
    bulkCategorize: vi.fn(async () => 1),
  };
  const messaging = { publish: vi.fn(async () => {}), consume: vi.fn() };
  const service = new BillsService(
    repo,
    ledger as unknown as LedgerService,
    messaging as unknown as MessagingService,
  );
  return { repo, ledger, messaging, service, rows };
};
type Setup = ReturnType<typeof setup>;
const dates = ({ repo }: Setup) => repo.rows.map((r) => r.dueDate).sort();

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-05-12T10:00:00Z'), toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('BillsService: bills', () => {
  it('creates a bill with what is due 60 days around today', async () => {
    const s = setup();
    const bill = await s.service.create(
      A,
      input({ startsOn: '2025-12-31', matchPattern: ' ', endsOn: null }),
    );
    expect(bill).toMatchObject({
      name: 'Rent',
      dayOfMonth: 31,
      everyMonths: 1,
      isEstimate: false,
      matchPattern: null,
    });
    expect(dates(s)).toEqual([
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
      '2026-06-30',
    ]);
    expect(s.messaging.publish).toHaveBeenCalledWith('bills.changed', A);
    expect(await s.service.list(A)).toHaveLength(1);
  });

  it('running the plan again adds nothing; later it adds the next month', async () => {
    const s = setup();
    await s.service.create(A, input());
    expect(dates(s)).toEqual(['2026-05-10', '2026-06-10', '2026-07-10']);
    expect(await s.service.extendAll()).toBe(0);
    vi.setSystemTime(new Date('2026-06-12T10:00:00Z'));
    s.messaging.publish.mockClear();
    expect(await s.service.extendAll()).toBe(1);
    expect(dates(s)).toContain('2026-08-10');
    expect(s.messaging.publish).toHaveBeenCalledExactlyOnceWith(
      'bills.changed',
      A,
    );
  });

  it('plans every page of bills', async () => {
    const s = setup();
    for (let i = 0; i < 201; i++)
      await s.repo.create(`hh-${i}`, {
        ...input(),
        accountId: null,
        categoryId: null,
        isEstimate: true,
        everyMonths: 12,
        dayOfMonth: 10,
        endsOn: null,
        matchPattern: null,
      });
    s.repo.bills.sort((a, b) => a.id.localeCompare(b.id));
    expect(await s.service.extendAll()).toBe(201);
  });

  it.each([
    [{ name: ' ' }],
    [{ name: 'x'.repeat(101) }],
    [{ matchPattern: 'x'.repeat(201) }],
    [{ expectedAmount: 0 }],
    [{ expectedAmount: -5 }],
    [{ expectedAmount: Number.NaN }],
    [{ expectedAmount: 1e13 }],
    [{ everyMonths: 0 }],
    [{ everyMonths: 1.5 }],
    [{ everyMonths: 61 }],
    [{ startsOn: '2026-02-30' }],
    [{ endsOn: 'soon' }],
    [{ endsOn: '2026-05-09' }],
    [{ dayOfMonth: 11 }], // not the day it starts on
    [{ dayOfMonth: 32 }],
  ])('refuses %j', async (over) => {
    const { service, repo } = setup();
    await expect(service.create(A, input(over))).rejects.toMatchObject(
      code('INVALID_BILL'),
    );
    expect(repo.bills).toEqual([]);
  });

  it("takes day 31 for a shorter month's last day; checks account and category", async () => {
    const s = setup();
    await s.service.create(
      A,
      input({ startsOn: '2026-04-30', dayOfMonth: 31 }),
    );
    expect(dates(s)).toEqual(['2026-04-30', '2026-05-31', '2026-06-30']);
    await expect(
      s.service.create(A, input({ accountId: 'foreign' })),
    ).rejects.toMatchObject(code('ACCOUNT_NOT_FOUND'));
    await expect(
      s.service.create(A, input({ categoryId: 'foreign' })),
    ).rejects.toMatchObject(code('CATEGORY_NOT_FOUND'));
    await expect(
      s.service.create(A, input({ accountId: 'bank', categoryId: 'housing' })),
    ).resolves.toMatchObject({ accountId: 'bank', categoryId: 'housing' });
  });

  it('a new schedule keeps what was paid, and no month gets two', async () => {
    const s = setup();
    const { id } = await s.service.create(A, input());
    const [may] = s.repo.rows;
    await s.service.match(A, may!.id, null);
    await s.service.update(A, id, input({ startsOn: '2026-05-20' }));
    expect(dates(s)).toEqual(['2026-05-10', '2026-06-20']);
    // Another name does not touch them.
    const before = s.repo.rows.map((r) => r.id);
    await s.service.update(
      A,
      id,
      input({ startsOn: '2026-05-20', name: 'Flat' }),
    );
    expect(s.repo.rows.map((r) => r.id)).toEqual(before);
    await expect(s.service.update(A, 'nope', input())).rejects.toMatchObject(
      code('BILL_NOT_FOUND'),
    );
  });

  it('deletes', async () => {
    const s = setup();
    const { id } = await s.service.create(A, input());
    await expect(s.service.delete(B, id)).rejects.toMatchObject(
      code('BILL_NOT_FOUND'),
    );
    expect(await s.service.delete(A, id)).toBe(true);
    expect(s.repo.rows).toEqual([]);
  });

  it('isolates households', async () => {
    const { service } = setup();
    await assertTenantIsolation({
      tenants: [A, B],
      seed: async (t) => void (await service.create(t, input())),
      list: async (t) =>
        (await service.list(t)).map(() => ({ householdId: t.householdId })),
    });
  });

  it('a broker that is down does not fail a write', async () => {
    const s = setup();
    s.messaging.publish.mockRejectedValue(new Error('broker down'));
    await expect(s.service.create(A, input())).resolves.toBeDefined();
  });
});

describe('BillsService: payments', () => {
  it('finds the payment, and gives it the category of the bill', async () => {
    const s = setup([tx(), tx({ id: 't2', date: '2026-06-09' })]);
    await s.service.create(A, input({ categoryId: 'housing' }));
    expect(
      (await s.service.occurrences(A, '2026-05-01', '2026-07-31')).map((o) => [
        o.dueDate,
        o.status,
        o.transactionId,
      ]),
    ).toEqual([
      ['2026-05-10', 'paid', 't1'],
      ['2026-06-10', 'due', null], // not looked for before 3 June
      ['2026-07-10', 'due', null],
    ]);
    expect(s.ledger.bulkCategorize).toHaveBeenCalledExactlyOnceWith(
      A,
      ['t1'],
      'housing',
      { onlyUncategorized: true },
    );
    vi.setSystemTime(new Date('2026-06-10T10:00:00Z'));
    expect(await s.service.matchDue(A)).toBe(1);
    expect(await s.service.matchDue(A)).toBe(0);
  });

  it('leaves alone the category someone chose', async () => {
    const s = setup([tx({ categoryId: 'other' })]);
    await s.service.create(A, input({ categoryId: 'housing' }));
    expect(s.repo.rows[0]!.status).toBe('paid');
    expect(s.ledger.bulkCategorize).not.toHaveBeenCalled();
  });

  it('skips a match someone else just made', async () => {
    const s = setup([tx()]);
    vi.spyOn(s.repo, 'match').mockResolvedValue('gone');
    await s.service.create(A, input({ categoryId: 'housing' }));
    expect(s.ledger.bulkCategorize).not.toHaveBeenCalled();
  });

  it('after "not this one" the same row is not matched again', async () => {
    const s = setup([tx()]);
    await s.service.create(A, input());
    const [o] = s.repo.rows;
    expect(o!.transactionId).toBe('t1');
    expect(await s.service.reopen(A, o!.id)).toMatchObject({ status: 'due' });
    await s.service.onLedgerChanged(A);
    expect(o!.status).toBe('due');
    // By hand it still can be.
    expect(await s.service.match(A, o!.id, 't1')).toMatchObject({
      status: 'paid',
      transactionId: 't1',
    });
  });

  it('by hand: paid, skipped, and back', async () => {
    const s = setup();
    await s.service.create(A, input());
    const { id } = s.repo.rows[0]!;
    expect((await s.service.match(A, id, null)).status).toBe('paid');
    expect((await s.service.skip(A, id)).status).toBe('skipped');
    expect((await s.service.reopen(A, id)).status).toBe('due');
    for (const call of [
      s.service.match(B, id, null),
      s.service.skip(B, id),
      s.service.reopen(B, id),
      s.service.candidates(B, id),
    ])
      await expect(call).rejects.toMatchObject(code('BILL_NOT_FOUND'));
  });

  it('a payment pays one bill, and must be money out of this household', async () => {
    const s = setup([
      tx({ id: 'far', amount: -80 }),
      tx({ id: 'refund', amount: 90 }),
    ]);
    await s.service.create(A, input());
    const [may, june] = s.repo.rows;
    await s.service.match(A, may!.id, 'far');
    await expect(s.service.match(A, june!.id, 'far')).rejects.toMatchObject(
      code('TRANSACTION_ALREADY_MATCHED'),
    );
    await expect(s.service.match(A, june!.id, 'refund')).rejects.toMatchObject(
      code('INVALID_MATCH'),
    );
    await expect(s.service.match(A, june!.id, 'nope')).rejects.toMatchObject(
      code('TRANSACTION_NOT_FOUND'),
    );
    vi.spyOn(s.repo, 'match').mockResolvedValue('gone');
    await expect(s.service.match(A, june!.id, 'far')).rejects.toMatchObject(
      code('BILL_NOT_FOUND'),
    );
  });

  it('offers the closest amounts to choose from, without rows that pay another bill', async () => {
    const s = setup([
      tx({ id: 'a', amount: -5000 }),
      tx({ id: 'b', amount: -5199 }),
      tx({ id: 'c', amount: 5200 }),
      tx({ id: 'd', amount: -5100, date: '2026-05-20' }),
      tx({ id: 'e', amount: -5100, date: '2026-07-20' }),
    ]);
    await s.service.create(A, input());
    const [may, june] = s.repo.rows;
    await s.service.match(A, june!.id, 'd');
    expect((await s.service.candidates(A, may!.id)).map((r) => r.id)).toEqual([
      'b',
      'a',
    ]);
  });

  it.each([
    ['2026-05-02', '2026-05-01'],
    ['x', '2026-05-01'],
    ['2026-05-01', 'x'],
    ['2026-01-01', '2028-01-01'],
  ])('refuses the range %s to %s', async (from, to) => {
    await expect(
      setup().service.occurrences(A, from, to),
    ).rejects.toMatchObject(code('INVALID_FILTER'));
  });
});

describe('BillsService: suggestions', () => {
  const phone = (id: string, date: string, over = {}) =>
    tx({ id, date, amount: -99, description: 'Phone Demo', ...over });
  const monthly = () => [
    phone('p1', '2026-03-05'),
    phone('p2', '2026-04-05'),
    phone('p3', '2026-05-05'),
  ];

  it('suggests a regular charge until it is a bill', async () => {
    const s = setup(monthly());
    const [found, ...rest] = await s.service.suggestions(A);
    expect(rest).toEqual([]);
    expect(found).toMatchObject({
      name: 'Phone Demo',
      startsOn: '2026-06-05',
      matchPattern: 'phone demo',
    });
    await s.service.create(A, found!);
    expect(await s.service.suggestions(A)).toEqual([]);
  });

  it('not when one of its charges already pays a bill', async () => {
    const s = setup(monthly());
    await s.service.create(
      A,
      input({ name: 'Mobile', expectedAmount: 99, startsOn: '2026-05-05' }),
    );
    expect(s.repo.rows[0]!.transactionId).toBe('p3');
    expect(await s.service.suggestions(A)).toEqual([]);
  });

  it('forgets one for good, in that household only', async () => {
    const s = setup(monthly());
    const [found] = await s.service.suggestions(A);
    expect(await s.service.dismissSuggestion(A, found!.id)).toBe(true);
    expect(await s.service.suggestions(A)).toEqual([]);
    expect(await s.service.suggestions(B)).toHaveLength(1);
    await expect(s.service.dismissSuggestion(A, 'x')).rejects.toMatchObject(
      code('BILL_SUGGESTION_NOT_FOUND'),
    );
  });
});

describe('BillsWorker', () => {
  const start = async (
    scheduleIntervalMs: number,
    extendAll = vi.fn(async () => 2),
  ) => {
    const messaging = { consume: vi.fn() };
    const bills = { extendAll, onLedgerChanged: vi.fn() };
    const worker = new BillsWorker(
      messaging as unknown as MessagingService,
      bills as unknown as BillsService,
      { databaseUrl: '', scheduleIntervalMs },
    );
    await worker.onApplicationBootstrap();
    const [options, handler] = messaging.consume.mock.calls[0]!;
    return { worker, bills, options, handler };
  };

  it('matches the household whose ledger changed', async () => {
    const { bills, options, handler, worker } = await start(0);
    expect(options).toMatchObject({
      name: 'bills.match',
      bindings: ['ledger.transactions.changed'],
    });
    await handler({ householdId: 'hh-a', count: 3 });
    expect(bills.onLedgerChanged).toHaveBeenCalledWith(A);
    await expect(handler({})).rejects.toThrow('Malformed');
    expect(bills.extendAll).not.toHaveBeenCalled(); // 0 = off
    worker.onModuleDestroy();
  });

  it('plans at the start and on the timer, and survives a failure', async () => {
    vi.useRealTimers();
    const extendAll = vi
      .fn<() => Promise<number>>()
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValue(0);
    const { worker } = await start(5, extendAll as never);
    await vi.waitFor(() =>
      expect(extendAll.mock.calls.length).toBeGreaterThan(2),
    );
    worker.onModuleDestroy();
  });
});

describe('BillsResolver', () => {
  it('exposes bills with no householdId argument', async () => {
    const app = await NestFactory.createApplicationContext(
      GraphQLSchemaBuilderModule,
      { logger: false },
    );
    const sdl = printSchema(
      await app
        .get(GraphQLSchemaFactory)
        .create([BillsResolver, BillsSubscriptionsResolver]),
    );
    await app.close();
    for (const op of [
      'bills: [Bill!]!',
      'billOccurrences(from: String!, to: String!): [BillOccurrence!]!',
      'billCandidates(occurrenceId: ID!): [Transaction!]!',
      'billSuggestions: [BillSuggestion!]!',
      'updateBill(id: ID!, input: BillInputObject!): Bill!',
      'matchBill(occurrenceId: ID!, transactionId: ID): BillOccurrence!',
      'reopenBill(occurrenceId: ID!): BillOccurrence!',
      'billsChanged: Boolean!',
    ])
      expect(sdl).toContain(op);
    expect(sdl.toLowerCase()).not.toContain('householdid');
  });

  it('delegates with the tenant from context', () => {
    const service = Object.fromEntries(
      [
        'list',
        'occurrences',
        'candidates',
        'suggestions',
        'create',
        'update',
        'delete',
        'match',
        'skip',
        'reopen',
        'dismissSuggestion',
      ].map((k) => [k, vi.fn()]),
    );
    const r = new BillsResolver(service as unknown as BillsService);
    r.bills(A);
    r.billOccurrences(A, 'f', 't');
    r.billCandidates(A, 'o');
    r.billSuggestions(A);
    r.createBill(A, input());
    r.updateBill(A, 'b', input());
    r.deleteBill(A, 'b');
    r.matchBill(A, 'o');
    r.skipBill(A, 'o');
    r.reopenBill(A, 'o');
    r.dismissBillSuggestion(A, 's');
    for (const fn of Object.values(service))
      expect(fn).toHaveBeenCalledExactlyOnceWith(
        A,
        ...fn.mock.calls[0]!.slice(1),
      );
    expect(service['match']).toHaveBeenCalledWith(A, 'o', null);
  });

  it('subscribes to the household in the context', () => {
    const realtime = { subscribe: vi.fn() };
    new BillsSubscriptionsResolver(
      realtime as unknown as RealtimeService,
    ).billsChanged(A);
    expect(realtime.subscribe).toHaveBeenCalledWith(A, 'bills.changed');
  });
});

describe('modules', () => {
  it('export the service', () => {
    const useFactory = () => ({ databaseUrl: 'x', scheduleIntervalMs: 0 });
    for (const m of [
      BillsModule.registerAsync({ useFactory }),
      BillsWorkerModule.registerAsync({ useFactory }),
    ])
      expect(m.exports).toEqual([BillsService]);
  });
});
