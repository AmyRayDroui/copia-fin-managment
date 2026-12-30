import 'reflect-metadata';
import { AccountsModule, AccountsService } from '@hl/accounts/server';
import { MessagingModule, MessagingService } from '@hl/messaging/server';
import { assertTenantIsolation } from '@hl/tenancy/server';
import { NestFactory } from '@nestjs/core';
import {
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import { printSchema } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import {
  manualAccount,
  SYSTEM_CATEGORIES,
  TRANSACTIONS_CHANGED,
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
import { LedgerModule } from './ledger.module.js';
import { LedgerResolver } from './ledger.resolver.js';
import { LedgerService } from './ledger.service.js';
import { toMoney } from './money.js';

type Cat = CategoryView & { householdId: string };
type Tx = TransactionView & { householdId: string; dedupeKey: string };

/** In-memory stand-in for the Prisma repository; scopes by householdId like the real one. */
class MemoryRepo extends LedgerRepository {
  cats: Cat[] = [];
  txs: Tx[] = [];
  private n = 0;
  transaction = <T>(fn: () => Promise<T>) => fn();
  afterCommit = (fn: () => Promise<void>) => fn();
  async ensureSystemCategories(
    hh: string,
    defs: readonly {
      systemKey: string;
      kind: 'income' | 'expense';
      color: string;
    }[],
  ) {
    for (const d of defs)
      if (
        !this.cats.some(
          (c) => c.householdId === hh && c.systemKey === d.systemKey,
        )
      )
        this.cats.push({
          id: `c${++this.n}`,
          householdId: hh,
          parentId: null,
          name: null,
          ...d,
        });
  }
  async listCategories(hh: string) {
    return this.cats.filter((c) => c.householdId === hh);
  }
  async findCategory(hh: string, id: string) {
    return this.cats.find((c) => c.householdId === hh && c.id === id) ?? null;
  }
  async ownedCategoryIds(hh: string, ids: string[]) {
    return this.cats
      .filter((c) => c.householdId === hh && ids.includes(c.id))
      .map((c) => c.id);
  }
  async createCategory(hh: string, d: CategoryData) {
    const c: Cat = {
      id: `c${++this.n}`,
      householdId: hh,
      systemKey: null,
      ...d,
    };
    this.cats.push(c);
    return c;
  }
  async updateCategory(hh: string, id: string, p: Partial<CategoryData>) {
    const c = await this.findCategory(hh, id);
    return c ? Object.assign(c, p) : null;
  }
  async deleteCategory(hh: string, id: string) {
    const i = this.cats.findIndex((c) => c.householdId === hh && c.id === id);
    if (i < 0) return false;
    this.cats.splice(i, 1);
    this.txs.forEach((t) => t.categoryId === id && (t.categoryId = null));
    return true;
  }
  async page(
    hh: string,
    f: TransactionFilter,
    after: PageCursor | null,
    take: number,
  ) {
    const text = f.text?.toLowerCase();
    return this.txs
      .filter(
        (t) =>
          t.householdId === hh &&
          t.origin !== 'draft' &&
          (!f.accountId || t.accountId === f.accountId) &&
          (!f.categoryId || t.categoryId === f.categoryId) &&
          (!f.uncategorized || t.categoryId === null) &&
          (!f.kind || t.kind === f.kind) &&
          (!f.from || t.date >= f.from) &&
          (!f.to || t.date <= f.to) &&
          (!text || t.description.toLowerCase().includes(text)) &&
          (!after ||
            t.date < after.date ||
            (t.date === after.date && t.id < after.id)),
      )
      .sort((a, b) =>
        a.date === b.date ? (a.id < b.id ? 1 : -1) : a.date < b.date ? 1 : -1,
      )
      .slice(0, take);
  }
  async findTransaction(hh: string, id: string) {
    return this.txs.find((x) => x.householdId === hh && x.id === id) ?? null;
  }
  async updateTransaction(hh: string, id: string, p: ManualPatch) {
    const t = await this.findTransaction(hh, id);
    return t ? Object.assign(t, p) : null;
  }
  async lockWithPairs(hh: string, ids: string[]) {
    const mine = this.txs.filter((t) => t.householdId === hh);
    const pairs = mine
      .filter((t) => ids.includes(t.id) && t.transferPairId)
      .map((t) => t.transferPairId);
    return mine
      .filter((t) => ids.includes(t.id) || pairs.includes(t.transferPairId))
      .map((t) => ({ ...t }));
  }
  async setTransfer(hh: string, id: string, p: TransferPatch) {
    Object.assign((await this.findTransaction(hh, id))!, p);
  }
  async setTransferIfUntouched(hh: string, ids: string[], account: string) {
    const hit = this.txs.filter(
      (t) =>
        t.householdId === hh &&
        ids.includes(t.id) &&
        t.kind === 'regular' &&
        t.categoryId === null &&
        t.accountId !== account,
    );
    for (const t of hit)
      Object.assign(t, { kind: 'transfer', counterpartAccountId: account });
    return hit.length;
  }
  async oppositeRows(
    tx: TransactionView,
    hh: string,
    r: { from: string; to: string },
  ) {
    return this.txs.filter(
      (t) =>
        t.householdId === hh &&
        t.accountId !== tx.accountId &&
        t.amount === -tx.amount &&
        !t.transferPairId &&
        t.date >= r.from &&
        t.date <= r.to,
    );
  }
  countKind = vi.fn(async () => 2);
  async setCategory(
    hh: string,
    ids: string[],
    categoryId: string | null,
    onlyUncategorized = false,
  ) {
    const hit = this.txs.filter(
      (t) =>
        t.householdId === hh &&
        ids.includes(t.id) &&
        (!onlyUncategorized || t.categoryId === null),
    );
    hit.forEach((t) => (t.categoryId = categoryId));
    return hit.length;
  }
  async insertMany(hh: string, rows: NewTransaction[]) {
    let inserted = 0;
    for (const r of rows) {
      if (
        this.txs.some(
          (t) => t.accountId === r.accountId && t.dedupeKey === r.dedupeKey,
        )
      )
        continue;
      this.txs.push({
        id: `t${String(++this.n).padStart(4, '0')}`,
        householdId: hh,
        merchant: null,
        categoryId: null,
        importJobId: null,
        note: null,
        origin: 'import',
        kind: 'regular',
        counterpartAccountId: null,
        transferPairId: null,
        ...r,
      });
      inserted++;
    }
    return inserted;
  }
  async drafts(hh: string) {
    return this.txs.filter((t) => t.householdId === hh && t.origin === 'draft');
  }
  lockDrafts = vi.fn(async () => {});
  private readonly merged = new Map<string, string>();
  async knowsDraft(hh: string, key: string) {
    return (
      [...this.merged.values()].includes(key) ||
      this.txs.some((t) => t.householdId === hh && t.dedupeKey === key)
    );
  }
  async draftMatches(hh: string, days: number) {
    const near = (a: string, b: string) =>
      Math.abs(Date.parse(a) - Date.parse(b)) <= days * 86_400_000;
    return (await this.drafts(hh)).flatMap((d) =>
      this.txs
        .filter(
          (r) =>
            r.householdId === hh &&
            r.origin === 'import' &&
            r.kind === 'regular' &&
            r.amount === d.amount &&
            !this.merged.has(r.id) &&
            near(r.date, d.date),
        )
        .map((r) => ({ draftId: d.id, rowId: r.id })),
    );
  }
  async absorbDraft(hh: string, draftId: string, rowId: string) {
    const [d, r] = [draftId, rowId].map((id) =>
      this.txs.find((t) => t.id === id)!,
    ) as [Tx, Tx];
    r.categoryId = d.categoryId ?? r.categoryId;
    r.note = r.note ?? d.note;
    this.merged.set(rowId, d.dedupeKey);
  }
  async createTransaction(hh: string, row: NewTransaction) {
    await this.insertMany(hh, [row]);
    return this.txs.at(-1)!;
  }
  async deleteTransactions(hh: string, ids: string[]) {
    const before = this.txs.length;
    this.txs = this.txs.filter(
      (t) => !(t.householdId === hh && ids.includes(t.id)),
    );
    return before - this.txs.length;
  }
  async idsOfImportJob(hh: string, importJobId: string) {
    return this.txs
      .filter((t) => t.householdId === hh && t.importJobId === importJobId)
      .map((t) => t.id);
  }
  async countByImportJob(hh: string, importJobId: string) {
    return this.txs.filter(
      (t) => t.householdId === hh && t.importJobId === importJobId,
    ).length;
  }
  aggregateByCategory = vi.fn(async () => []);
  aggregateByMonth = vi.fn(async () => []);
}

const A = { householdId: 'hh-a' };
const B = { householdId: 'hh-b' };
const code = (c: string) => ({ extensions: { code: c } });

function setup() {
  const repo = new MemoryRepo();
  const owned = new Map<string, Set<string>>([
    ['hh-a', new Set(['acc-a', 'card-a'])],
    ['hh-b', new Set(['acc-b'])],
  ]);
  const accounts = {
    assertOwned: vi.fn(async (t: { householdId: string }, ids: string[]) => {
      if (!ids.every((i) => owned.get(t.householdId)?.has(i)))
        throw Object.assign(new Error('x'), code('ACCOUNT_NOT_FOUND'));
    }),
    list: vi.fn(async (t: { householdId: string }) =>
      [...owned.get(t.householdId)!].map((id) => ({ id, currency: 'ILS' })),
    ),
  };
  const messaging = { publish: vi.fn(async () => {}) };
  const service = new LedgerService(
    repo,
    accounts as unknown as AccountsService,
    messaging as unknown as MessagingService,
  );
  const row = (
    n: number,
    over: Partial<NewTransaction> = {},
  ): NewTransaction => ({
    accountId: 'acc-a',
    date: '2026-03-10',
    amount: -n,
    currency: 'ILS',
    description: `Row ${n}`,
    dedupeKey: `k${n}`,
    ...over,
  });
  return { repo, service, accounts, messaging, row };
}

describe('toMoney', () => {
  it('converts Decimal-like values to 2-decimal numbers', () => {
    expect(toMoney({ toString: () => '-12.30' })).toBe(-12.3);
    expect(toMoney({ toString: () => '0.10' })).toBe(0.1);
    expect(toMoney({ toString: () => '1234567890.12' })).toBe(1234567890.12);
  });
});

describe('categories', () => {
  it('lazily creates the system categories, idempotently, per household', async () => {
    const { service, repo } = setup();
    const a1 = await service.categories(A);
    const a2 = await service.categories(A);
    expect(a1).toHaveLength(SYSTEM_CATEGORIES.length);
    expect(a2).toHaveLength(SYSTEM_CATEGORIES.length);
    expect(repo.cats).toHaveLength(SYSTEM_CATEGORIES.length);
    await service.categories(B);
    expect(repo.cats).toHaveLength(2 * SYSTEM_CATEGORIES.length);
  });

  it('creates, updates and deletes user categories', async () => {
    const { service, repo, row } = setup();
    const parent = await service.createCategory(A, {
      name: ' Pets ',
      kind: 'expense',
      color: '#aabbcc',
    });
    expect(parent).toMatchObject({ name: 'Pets', systemKey: null });
    const child = await service.createCategory(A, {
      name: 'Vet',
      kind: 'expense',
      color: '#aabbcc',
      parentId: parent.id,
    });
    expect(child.parentId).toBe(parent.id);
    expect(
      await service.updateCategory(A, child.id, {
        name: 'Vets',
        color: '#000000',
        parentId: null,
      }),
    ).toMatchObject({ name: 'Vets', color: '#000000', parentId: null });
    await service.updateCategory(A, child.id, { name: null, color: null });
    await repo.insertMany('hh-a', [row(1, { categoryId: child.id })]);
    expect(await service.deleteCategory(A, child.id)).toBe(true);
    expect(repo.txs[0]!.categoryId).toBeNull();
  });

  it('deleting a category runs every cleanup hook first and tells clients', async () => {
    const { service, repo, messaging } = setup();
    const c = await service.createCategory(A, {
      name: 'Pets',
      kind: 'expense',
      color: '#aabbcc',
    });
    const categoryDeleted = vi.fn(async () => {
      expect(repo.cats).toContainEqual(expect.objectContaining({ id: c.id }));
    });
    service.registerCleanup({ categoryDeleted });
    await service.deleteCategory(A, c.id);
    expect(categoryDeleted).toHaveBeenCalledExactlyOnceWith(A, c.id);
    expect(messaging.publish).toHaveBeenCalledOnce();
  });

  it.each([
    [{ name: ' ', kind: 'expense', color: '#aabbcc' }],
    [{ name: 'x'.repeat(101), kind: 'expense', color: '#aabbcc' }],
    [{ name: 'x', kind: 'other', color: '#aabbcc' }],
    [{ name: 'x', kind: 'income', color: 'red' }],
  ])('rejects invalid category %j', async (input) => {
    await expect(
      setup().service.createCategory(A, input),
    ).rejects.toMatchObject(code('INVALID_CATEGORY'));
  });

  it('rejects bad updates and parents', async () => {
    const { service } = setup();
    const top = await service.createCategory(A, {
      name: 'T',
      kind: 'expense',
      color: '#aabbcc',
    });
    const sub = await service.createCategory(A, {
      name: 'S',
      kind: 'expense',
      color: '#aabbcc',
      parentId: top.id,
    });
    await expect(
      service.updateCategory(A, top.id, { color: 'nope' }),
    ).rejects.toMatchObject(code('INVALID_CATEGORY'));
    await expect(
      service.updateCategory(A, top.id, { parentId: top.id }),
    ).rejects.toMatchObject(code('INVALID_CATEGORY'));
    await expect(
      service.updateCategory(A, top.id, { parentId: sub.id }),
    ).rejects.toMatchObject(code('INVALID_CATEGORY'));
    await expect(
      service.createCategory(A, {
        name: 'x',
        kind: 'expense',
        color: '#aabbcc',
        parentId: 'nope',
      }),
    ).rejects.toMatchObject(code('CATEGORY_NOT_FOUND'));
    await expect(service.updateCategory(A, 'nope', {})).rejects.toMatchObject(
      code('CATEGORY_NOT_FOUND'),
    );
    await expect(service.deleteCategory(A, 'nope')).rejects.toMatchObject(
      code('CATEGORY_NOT_FOUND'),
    );
  });

  it('system categories cannot be renamed, re-parented or deleted, but can be recolored', async () => {
    const { service } = setup();
    const groceries = (await service.categories(A)).find(
      (c) => c.systemKey === 'groceries',
    )!;
    const user = await service.createCategory(A, {
      name: 'U',
      kind: 'expense',
      color: '#aabbcc',
    });
    await expect(
      service.updateCategory(A, groceries.id, { name: 'Food' }),
    ).rejects.toMatchObject(code('CATEGORY_SYSTEM_LOCKED'));
    await expect(
      service.updateCategory(A, groceries.id, { parentId: user.id }),
    ).rejects.toMatchObject(code('CATEGORY_SYSTEM_LOCKED'));
    await expect(service.deleteCategory(A, groceries.id)).rejects.toMatchObject(
      code('CATEGORY_SYSTEM_LOCKED'),
    );
    expect(
      await service.updateCategory(A, groceries.id, { color: '#123456' }),
    ).toMatchObject({ color: '#123456' });
  });
});

describe('transactions query', () => {
  const seed = async () => {
    const ctx = setup();
    const rows = [1, 2, 3, 4, 5].map((n) =>
      ctx.row(n, {
        date: `2026-03-0${n}`,
        description: n === 4 ? 'Cafe Roma' : `Row ${n}`,
      }),
    );
    await ctx.service.insertMany(A, rows);
    await ctx.repo.insertMany('hh-b', [ctx.row(9, { accountId: 'acc-b' })]);
    return ctx;
  };

  it('paginates by cursor, newest first, without overlaps', async () => {
    const { service } = await seed();
    const p1 = await service.transactions(A, {}, null, 2);
    expect(p1.edges.map((e) => e.node.date)).toEqual([
      '2026-03-05',
      '2026-03-04',
    ]);
    expect(p1.pageInfo.hasNextPage).toBe(true);
    const p2 = await service.transactions(A, {}, p1.pageInfo.endCursor, 2);
    expect(p2.edges.map((e) => e.node.date)).toEqual([
      '2026-03-03',
      '2026-03-02',
    ]);
    const p3 = await service.transactions(A, {}, p2.pageInfo.endCursor, 2);
    expect(p3.edges.map((e) => e.node.date)).toEqual(['2026-03-01']);
    expect(p3.pageInfo).toMatchObject({ hasNextPage: false });
  });

  it('breaks date ties by id and uses the default page size', async () => {
    const { service, row } = setup();
    await service.insertMany(A, [row(1), row(2), row(3)]);
    const p1 = await service.transactions(A, {}, null, 1);
    const p2 = await service.transactions(A, {}, p1.pageInfo.endCursor, 5);
    expect(p2.edges).toHaveLength(2);
    expect(
      new Set([p1.edges[0]!.node.id, ...p2.edges.map((e) => e.node.id)]).size,
    ).toBe(3);
    expect((await service.transactions(A)).edges).toHaveLength(3);
  });

  it('returns an empty page with a null cursor', async () => {
    const { service } = setup();
    expect(await service.transactions(A)).toEqual({
      edges: [],
      pageInfo: { hasNextPage: false, endCursor: null },
    });
  });

  it('filters by date range, account, category and text (trimmed)', async () => {
    const { service, repo } = await seed();
    const days = async (f: object) =>
      (await service.transactions(A, f)).edges.map((e) => e.node.date);
    expect(await days({ from: '2026-03-02', to: '2026-03-03' })).toEqual([
      '2026-03-03',
      '2026-03-02',
    ]);
    expect(await days({ text: '  cafe ' })).toEqual(['2026-03-04']);
    expect(await days({ text: '   ' })).toHaveLength(5);
    expect(await days({ accountId: 'acc-b' })).toEqual([]);
    repo.txs[0]!.categoryId = 'c1';
    expect(await days({ categoryId: 'c1' })).toHaveLength(1);
    expect(await days({ uncategorized: true })).toHaveLength(4);
  });

  it.each([
    [{ from: '2026-13-01' }, undefined, undefined],
    [{ to: 'yesterday' }, undefined, undefined],
    [{ kind: 'loan' as never }, undefined, undefined],
    [{}, undefined, 0],
    [{}, undefined, 201],
    [{}, undefined, 1.5],
  ])('rejects invalid filter/paging %j %j %j', async (f, after, first) => {
    await expect(
      setup().service.transactions(A, f, after, first),
    ).rejects.toMatchObject(code('INVALID_FILTER'));
  });

  it.each([
    '!!!',
    Buffer.from('nodelimiter').toString('base64url'),
    Buffer.from('bad|id').toString('base64url'),
  ])('rejects invalid cursor %j', async (cursor) => {
    await expect(
      setup().service.transactions(A, {}, cursor),
    ).rejects.toMatchObject(code('INVALID_CURSOR'));
  });
});

describe('writes emit ledger.transactions.changed', () => {
  it('insertMany: counts inserted rows, skips duplicates, publishes once with the tenant', async () => {
    const { service, messaging, row } = setup();
    expect(await service.insertMany(A, [row(1), row(2)])).toBe(2);
    expect(messaging.publish).toHaveBeenCalledWith(TRANSACTIONS_CHANGED, {
      householdId: 'hh-a',
      count: 2,
    });
    messaging.publish.mockClear();
    expect(await service.insertMany(A, [row(1), row(2)])).toBe(0);
    expect(messaging.publish).not.toHaveBeenCalled();
    expect(await service.insertMany(A, [])).toBe(0);
  });

  it("deleteByImportJob removes only that job's rows (own household) and publishes", async () => {
    const { service, messaging, row, repo } = setup();
    await service.insertMany(A, [
      row(1, { importJobId: 'j1' }),
      row(2, { importJobId: 'j1' }),
      row(3, { importJobId: 'j2' }),
      row(4),
    ]);
    messaging.publish.mockClear();
    expect(await service.deleteByImportJob(B, 'j1')).toBe(0);
    expect(messaging.publish).not.toHaveBeenCalled();
    expect(await service.deleteByImportJob(A, 'j1')).toBe(2);
    expect(repo.txs.map((t) => t.importJobId)).toEqual(['j2', null]);
    expect(messaging.publish).toHaveBeenCalledWith(TRANSACTIONS_CHANGED, {
      householdId: 'hh-a',
      count: 2,
    });
  });

  it('insertMany validates rows, account ownership and categories', async () => {
    const { service, row } = setup();
    for (const bad of [
      row(1, { amount: 1.005 }),
      row(1, { amount: Number.NaN }),
      row(1, { date: '2026-02-30' }),
      row(1, { dedupeKey: '' }),
      row(1, { currency: 'ils' }),
      row(1, { counterpartAccountId: 'acc-a' }), // to itself
    ])
      await expect(service.insertMany(A, [bad])).rejects.toMatchObject(
        code('INVALID_TRANSACTION'),
      );
    await expect(
      service.insertMany(A, [row(1, { accountId: 'acc-b' })]),
    ).rejects.toMatchObject(code('ACCOUNT_NOT_FOUND'));
    await expect(
      service.insertMany(A, [
        row(1, { kind: 'transfer', counterpartAccountId: 'acc-b' }),
      ]),
    ).rejects.toMatchObject(code('ACCOUNT_NOT_FOUND'));
    await expect(
      service.insertMany(A, [row(1, { categoryId: 'nope' })]),
    ).rejects.toMatchObject(code('CATEGORY_NOT_FOUND'));
    const cat = (await service.categories(A))[0]!;
    expect(
      await service.insertMany(A, [
        row(1, { categoryId: cat.id }),
        row(2, { categoryId: cat.id }),
      ]),
    ).toBe(2);
  });

  it('updateTransaction patches only the given fields and publishes', async () => {
    const { service, messaging, row } = setup();
    await service.insertMany(A, [row(1, { merchant: 'M' })]);
    messaging.publish.mockClear();
    const node = (await service.transactions(A)).edges[0]!.node;
    const cat = (await service.categories(A))[0]!;
    const u = await service.updateTransaction(A, node.id, {
      categoryId: cat.id,
      note: 'n',
    });
    expect(u).toMatchObject({ categoryId: cat.id, note: 'n', merchant: 'M' });
    expect(
      await service.updateTransaction(A, node.id, {
        categoryId: null,
        merchant: null,
      }),
    ).toMatchObject({ categoryId: null, merchant: null, note: 'n' });
    expect(messaging.publish).toHaveBeenCalledTimes(2);
    await expect(
      service.updateTransaction(A, node.id, { categoryId: 'nope' }),
    ).rejects.toMatchObject(code('CATEGORY_NOT_FOUND'));
    await expect(
      service.updateTransaction(A, 'nope', {}),
    ).rejects.toMatchObject(code('TRANSACTION_NOT_FOUND'));
  });

  it('bulkCategorize counts, publishes only when something changed, and validates', async () => {
    const { service, messaging, row } = setup();
    await service.insertMany(A, [row(1), row(2)]);
    messaging.publish.mockClear();
    const ids = (await service.transactions(A)).edges.map((e) => e.node.id);
    const cat = (await service.categories(A))[0]!;
    expect(await service.bulkCategorize(A, [...ids, 'ghost'], cat.id)).toBe(2);
    expect(messaging.publish).toHaveBeenCalledTimes(1);
    expect(await service.bulkCategorize(A, ['ghost'], null)).toBe(0);
    expect(messaging.publish).toHaveBeenCalledTimes(1);
    await expect(service.bulkCategorize(A, [], null)).rejects.toMatchObject(
      code('INVALID_TRANSACTION'),
    );
    await expect(
      service.bulkCategorize(A, Array(1001).fill('x'), null),
    ).rejects.toMatchObject(code('INVALID_TRANSACTION'));
    await expect(service.bulkCategorize(A, ids, 'nope')).rejects.toMatchObject(
      code('CATEGORY_NOT_FOUND'),
    );
  });

  it('a failing publish does not fail the committed write', async () => {
    const { service, messaging, row } = setup();
    messaging.publish.mockRejectedValueOnce(new Error('broker down'));
    expect(await service.insertMany(A, [row(1)])).toBe(1);
  });
});

describe('drafts from a connected app', () => {
  const draft = (over = {}) => ({
    accountId: 'acc-a',
    date: '2026-03-10',
    amount: -184.9,
    currency: 'ILS',
    description: ' Demo Market ',
    key: 'draft:l1:trip-1',
    ...over,
  });
  const bank = (over = {}) => ({
    accountId: 'acc-a',
    date: '2026-03-12',
    amount: -184.9,
    currency: 'ILS',
    description: 'DEMO MARKET LTD',
    dedupeKey: 'bank-1',
    ...over,
  });

  it('waits on a list of its own, once, whatever is sent again', async () => {
    const { service } = setup();
    await service.createDraft(A, draft());
    await service.createDraft(A, draft({ amount: -5 }));
    expect(await service.drafts(A)).toMatchObject([
      { origin: 'draft', amount: -184.9, description: 'Demo Market' },
    ]);
    expect(await service.drafts(B)).toEqual([]);
    expect((await service.transactions(A)).edges).toEqual([]);
  });

  it.each([
    [{ accountId: 'nope' }, 'ACCOUNT_NOT_FOUND'],
    [{ date: '2026-02-30' }, 'INVALID_TRANSACTION'],
    [{ amount: 0 }, 'INVALID_TRANSACTION'],
    [{ currency: 'USD' }, 'INVALID_TRANSACTION'],
  ])('refuses %j', async (over, error) => {
    const { service } = setup();
    await expect(service.createDraft(A, draft(over))).rejects.toMatchObject(
      code(error),
    );
  });

  it('its bank row replaces it and keeps the category and note, in either order', async () => {
    const { service } = setup();
    const [category] = await service.categories(A);
    await service.createDraft(A, draft());
    const [waiting] = await service.drafts(A);
    await service.updateTransaction(A, waiting!.id, {
      categoryId: category!.id,
      note: 'for the party',
    });
    await service.insertMany(A, [bank()]);
    const rows = async () =>
      (await service.transactions(A)).edges.map((e) => e.node);
    expect(await service.drafts(A)).toEqual([]);
    expect(await rows()).toMatchObject([
      {
        description: 'DEMO MARKET LTD',
        origin: 'import',
        categoryId: category!.id,
        note: 'for the party',
      },
    ]);
    // sent again: still one expense
    await service.createDraft(A, draft());
    expect(await service.drafts(A)).toEqual([]);
    // another trip for the same amount is another expense, this row is taken
    await service.createDraft(A, draft({ key: 'draft:l1:trip-2' }));
    expect(await service.drafts(A)).toHaveLength(1);
    // and here the bank was first
    await service.insertMany(A, [bank({ dedupeKey: 'bank-2', amount: -7 })]);
    await service.createDraft(
      A,
      draft({ key: 'draft:l1:trip-3', amount: -7, description: '' }),
    );
    expect(await service.drafts(A)).toHaveLength(1);
    expect(await rows()).toHaveLength(2);
  });

  it('a person can confirm or delete it, and nothing else', async () => {
    const { service } = setup();
    await service.createDraft(A, draft({ description: '' }));
    await service.createDraft(A, draft({ key: 'k2' }));
    const [first, second] = await service.drafts(A);
    await expect(service.confirmDraft(A, first!.id)).rejects.toMatchObject(
      code('INVALID_TRANSACTION'), // it needs a name
    );
    await expect(
      service.confirmDraft(B, first!.id, 'Shopping'),
    ).rejects.toMatchObject(code('DRAFT_NOT_FOUND'));
    for (const refused of [
      service.updateManualTransaction(A, first!.id, { amount: -1 }),
      service.markTransfer(A, first!.id, {}),
    ])
      await expect(refused).rejects.toMatchObject(
        code('TRANSACTION_NOT_FOUND'),
      );
    expect(
      await service.confirmDraft(A, first!.id, ' Shopping '),
    ).toMatchObject({ origin: 'manual', description: 'Shopping' });
    await expect(
      service.confirmDraft(A, first!.id, 'Shopping'),
    ).rejects.toMatchObject(code('DRAFT_NOT_FOUND'));
    expect(await service.deleteTransaction(A, second!.id)).toBe(true);
    expect(await service.drafts(A)).toEqual([]);
    expect((await service.transactions(A)).edges).toHaveLength(1);
  });
});

describe('rows typed in by hand', () => {
  it('suggests the cash account, else the first one', () => {
    const [bank, cashAccount] = [{ type: 'bank' }, { type: 'cash' }];
    expect(manualAccount([bank!, cashAccount!])).toBe(cashAccount);
    expect(manualAccount([bank!])).toBe(bank);
    expect(manualAccount([])).toBeUndefined();
  });

  const cash = {
    accountId: 'acc-a',
    date: '2026-03-10',
    amount: -25.5,
    description: ' Kiosk ',
    note: ' ',
  };

  it('creates, edits and deletes one, telling clients each time', async () => {
    const { service, repo, messaging } = setup();
    const cat = (await service.categories(A))[0]!;
    const row = await service.createTransaction(A, {
      ...cash,
      categoryId: cat.id,
    });
    expect(row).toMatchObject({
      origin: 'manual',
      kind: 'regular',
      description: 'Kiosk',
      amount: -25.5,
      currency: 'ILS',
      note: null,
      categoryId: cat.id,
    });
    // The same purchase twice is two purchases.
    await service.createTransaction(A, cash);
    expect(repo.txs.map((t) => t.dedupeKey.slice(0, 7))).toEqual([
      'manual:',
      'manual:',
    ]);
    expect(
      await service.updateManualTransaction(A, row.id, {
        accountId: 'card-a',
        date: '2026-03-11',
        amount: 30,
        description: 'Refund',
        note: 'x',
        categoryId: null,
      }),
    ).toMatchObject({
      accountId: 'card-a',
      date: '2026-03-11',
      amount: 30,
      description: 'Refund',
      note: 'x',
      categoryId: null,
    });
    expect(
      await service.updateManualTransaction(A, row.id, {
        amount: null as never, // GraphQL's explicit null: a required field stays as it is
        note: null,
      }),
    ).toMatchObject({ amount: 30, note: null, description: 'Refund' });
    expect(await service.deleteTransaction(A, row.id)).toBe(true);
    expect(repo.txs).toHaveLength(1);
    expect(messaging.publish).toHaveBeenCalledTimes(5);
  });

  it.each([
    { amount: 0 },
    { amount: 1.005 },
    { amount: 1e12 },
    { date: '2026-02-30' },
    { description: '  ' },
    { description: 'x'.repeat(201) },
    { note: 'x'.repeat(1001) },
  ])('refuses %j', async (bad) => {
    const { service, repo } = setup();
    await expect(
      service.createTransaction(A, { ...cash, ...bad }),
    ).rejects.toMatchObject(code('INVALID_TRANSACTION'));
    expect(repo.txs).toEqual([]);
  });

  it('refuses an account or category of another household', async () => {
    const { service } = setup();
    await expect(
      service.createTransaction(A, { ...cash, accountId: 'acc-b' }),
    ).rejects.toMatchObject(code('ACCOUNT_NOT_FOUND'));
    const foreign = (await service.categories(B))[0]!.id;
    await expect(
      service.createTransaction(A, { ...cash, categoryId: foreign }),
    ).rejects.toMatchObject(code('CATEGORY_NOT_FOUND'));
  });

  it('an imported row, or one of another household, can be neither edited nor deleted', async () => {
    const { service, repo, row } = setup();
    await service.insertMany(A, [row(1)]);
    const mine = await service.createTransaction(A, cash);
    for (const [tenant, id, why] of [
      [A, repo.txs[0]!.id, 'TRANSACTION_IMPORTED'],
      [B, mine.id, 'TRANSACTION_NOT_FOUND'],
    ] as const) {
      await expect(
        service.updateManualTransaction(tenant, id, { amount: 5 }),
      ).rejects.toMatchObject(code(why));
      await expect(service.deleteTransaction(tenant, id)).rejects.toMatchObject(
        code(why),
      );
    }
    expect(repo.txs).toHaveLength(2);
  });

  it('keeps the two sides of a pair matching', async () => {
    const { service } = setup();
    const out = await service.createTransaction(A, cash);
    const into = await service.createTransaction(A, {
      ...cash,
      accountId: 'card-a',
      amount: 25.5,
    });
    await service.markTransfer(A, out.id, { pairWithId: into.id });
    const change = (patch: object) =>
      service.updateManualTransaction(A, out.id, patch);
    await expect(change({ amount: -1 })).rejects.toMatchObject(
      code('TRANSACTION_PAIRED'),
    );
    await expect(change({ accountId: 'card-a' })).rejects.toMatchObject(
      code('TRANSACTION_PAIRED'),
    );
    // Saying the same thing again, or fixing the day, is fine.
    expect(
      await change({ amount: -25.5, accountId: 'acc-a', date: '2026-03-12' }),
    ).toMatchObject({ date: '2026-03-12', kind: 'transfer' });
    await service.unmarkTransfer(A, out.id);
    await service.markTransfer(A, out.id, { counterpartAccountId: 'card-a' });
    await expect(change({ accountId: 'card-a' })).rejects.toMatchObject(
      code('INVALID_TRANSFER'),
    );
  });
});

describe('transfers', () => {
  /** A bank payment, its card side, and rows that must not be offered as the other side. */
  const seed = async () => {
    const ctx = setup();
    const add = async (over: Partial<NewTransaction>) => {
      await ctx.service.insertMany(A, [
        ctx.row(1, { dedupeKey: `t${ctx.repo.txs.length}`, ...over }),
      ]);
      return ctx.repo.txs.at(-1)!;
    };
    const bank = await add({ amount: -300, date: '2026-03-10' });
    const later = await add({
      amount: 300,
      accountId: 'card-a',
      date: '2026-03-15',
    });
    const near = await add({
      amount: 300,
      accountId: 'card-a',
      date: '2026-03-09',
    });
    await add({ amount: 300, accountId: 'card-a', date: '2026-04-10' }); // too far
    await add({ amount: 300, date: '2026-03-10' }); // same account
    const other = await add({ amount: 299, accountId: 'card-a' });
    ctx.messaging.publish.mockClear();
    return { ...ctx, bank, near, later, other };
  };

  it('offers rows of other accounts with the opposite amount, nearest first', async () => {
    const { service, bank, near, later } = await seed();
    expect(await service.transferCandidates(A, bank.id)).toEqual([near, later]);
    bank.amount = 0;
    expect(await service.transferCandidates(A, bank.id)).toEqual([]);
    await expect(service.transferCandidates(B, bank.id)).rejects.toMatchObject(
      code('TRANSACTION_NOT_FOUND'),
    );
  });

  it('marks one row, with or without the other account, and lists by kind', async () => {
    const { service, messaging, bank, other } = await seed();
    expect(await service.markTransfer(A, bank.id, {})).toMatchObject({
      id: bank.id,
      kind: 'transfer',
      counterpartAccountId: null,
      transferPairId: null,
    });
    await service.markTransfer(A, other.id, { counterpartAccountId: 'acc-a' });
    expect(other).toMatchObject({
      kind: 'transfer',
      counterpartAccountId: 'acc-a',
    });
    expect(messaging.publish).toHaveBeenLastCalledWith(TRANSACTIONS_CHANGED, {
      householdId: 'hh-a',
      count: 1,
    });
    const kinds = async (kind: 'regular' | 'transfer') =>
      (await service.transactions(A, { kind })).edges.length;
    expect([await kinds('transfer'), await kinds('regular')]).toEqual([2, 4]);
  });

  it('pairs two rows, refuses to pair them again, and unmarks both sides', async () => {
    const { service, messaging, bank, near, later } = await seed();
    const row = await service.markTransfer(A, bank.id, { pairWithId: near.id });
    expect(row.transferPairId).toBeTruthy();
    expect(near).toMatchObject({
      kind: 'transfer',
      counterpartAccountId: 'acc-a',
      transferPairId: row.transferPairId,
    });
    expect(bank.counterpartAccountId).toBe('card-a');
    for (const [id, to] of [
      [bank.id, {}],
      [near.id, { counterpartAccountId: 'acc-a' }],
      [bank.id, { pairWithId: later.id }],
      [later.id, { pairWithId: bank.id }],
    ] as const)
      await expect(service.markTransfer(A, id, to)).rejects.toMatchObject(
        code('TRANSFER_ALREADY_PAIRED'),
      );
    messaging.publish.mockClear();
    await service.unmarkTransfer(A, near.id);
    for (const t of [bank, near])
      expect(t).toMatchObject({
        kind: 'regular',
        counterpartAccountId: null,
        transferPairId: null,
      });
    expect(messaging.publish).toHaveBeenCalledExactlyOnceWith(
      TRANSACTIONS_CHANGED,
      { householdId: 'hh-a', count: 2 },
    );
  });

  it('refuses rows that cannot be two sides of one transfer', async () => {
    const { service, repo, bank, near, other } = await seed();
    const same = repo.txs.find((t) => t.accountId === 'acc-a' && t !== bank)!;
    const refused = (id: string, to: object) =>
      expect(service.markTransfer(A, id, to)).rejects;
    await refused(bank.id, { pairWithId: other.id }).toMatchObject(
      code('INVALID_TRANSFER'), // different amounts
    );
    await refused(bank.id, { pairWithId: same.id }).toMatchObject(
      code('INVALID_TRANSFER'), // same account
    );
    await refused(bank.id, { pairWithId: bank.id }).toMatchObject(
      code('INVALID_TRANSFER'),
    );
    await refused(bank.id, { counterpartAccountId: 'acc-a' }).toMatchObject(
      code('INVALID_TRANSFER'), // to itself
    );
    near.currency = 'USD';
    await refused(bank.id, { pairWithId: near.id }).toMatchObject(
      code('INVALID_TRANSFER'),
    );
    await refused(bank.id, { counterpartAccountId: 'acc-b' }).toMatchObject(
      code('ACCOUNT_NOT_FOUND'),
    );
    expect(repo.txs.every((t) => t.kind === 'regular')).toBe(true);
  });

  it('another household can neither mark, pair nor unmark', async () => {
    const { service, repo, row, bank } = await seed();
    await repo.insertMany('hh-b', [
      row(1, { accountId: 'acc-b', amount: 300, dedupeKey: 'b' }),
    ]);
    const foreign = repo.txs.at(-1)!;
    for (const act of [
      service.markTransfer(B, bank.id, {}),
      service.markTransfer(A, bank.id, { pairWithId: foreign.id }),
      service.unmarkTransfer(B, bank.id),
    ])
      await expect(act).rejects.toMatchObject(code('TRANSACTION_NOT_FOUND'));
  });

  it('rules mark many at once, but leave what someone has touched', async () => {
    const { service, repo, messaging, bank, near, other } = await seed();
    near.categoryId = 'c1'; // someone chose a category
    expect(
      await service.bulkMarkTransfer(A, [bank.id, near.id, other.id], 'card-a'),
    ).toBe(1);
    expect(repo.txs.filter((t) => t.kind === 'transfer')).toEqual([bank]);
    expect(messaging.publish).toHaveBeenCalledOnce();
    await expect(
      service.bulkMarkTransfer(A, [], 'card-a'),
    ).rejects.toMatchObject(code('INVALID_TRANSACTION'));
    await expect(
      service.bulkMarkTransfer(A, [bank.id], 'acc-b'),
    ).rejects.toMatchObject(code('ACCOUNT_NOT_FOUND'));
    expect(await service.accountIds(A)).toEqual(['acc-a', 'card-a']);
  });

  it('counts transfers of a range', async () => {
    const { service, repo } = setup();
    const range = { from: '2026-01-01', to: '2026-01-31' };
    expect(await service.countTransfers(A, range)).toBe(2);
    expect(repo.countKind).toHaveBeenCalledWith('hh-a', 'transfer', range);
  });
});

describe('aggregateByCategory', () => {
  it('delegates to the repository scoped by the tenant and validates the range', async () => {
    const { service, repo } = setup();
    await service.aggregateByMonth(A, { from: '2026-01-01', to: '2026-12-31' });
    await expect(
      service.aggregateByMonth(A, { from: '2026-02-01', to: '2026-01-31' }),
    ).rejects.toMatchObject(code('INVALID_FILTER'));
    await service.aggregateByCategory(A, {
      from: '2026-01-01',
      to: '2026-01-31',
      accountId: 'a',
    });
    expect(repo.aggregateByCategory).toHaveBeenCalledWith('hh-a', {
      from: '2026-01-01',
      to: '2026-01-31',
      accountId: 'a',
    });
    await expect(
      service.aggregateByCategory(A, { from: '2026-02-01', to: '2026-01-31' }),
    ).rejects.toMatchObject(code('INVALID_FILTER'));
    await expect(
      service.aggregateByCategory(A, { from: 'x', to: '2026-01-31' }),
    ).rejects.toMatchObject(code('INVALID_FILTER'));
    await expect(
      service.aggregateByCategory(A, { from: '2026-01-01', to: 'x' }),
    ).rejects.toMatchObject(code('INVALID_FILTER'));
  });
});

describe('tenant isolation', () => {
  it('household A never reads household B (kernel harness)', async () => {
    const { service, repo, row } = setup();
    await assertTenantIsolation({
      seed: async (t) => {
        await repo.insertMany(t.householdId, [
          row(1, { dedupeKey: t.householdId }),
        ]);
        await service.categories(t);
      },
      list: async (t) => [
        ...(await service.transactions(t)).edges.map((e) => ({
          householdId: repo.txs.find((x) => x.id === e.node.id)!.householdId,
        })),
        ...(await service.categories(t)).map((c) => ({
          householdId: repo.cats.find((x) => x.id === c.id)!.householdId,
        })),
      ],
    });
  });

  it('A cannot read, update, categorize or delete B rows by id', async () => {
    const { service, repo, row } = setup();
    await repo.insertMany('hh-b', [row(1, { accountId: 'acc-b' })]);
    const bTx = repo.txs[0]!;
    const bCat = (await service.categories(B))[0]!;
    const bUser = await service.createCategory(B, {
      name: 'x',
      kind: 'expense',
      color: '#aabbcc',
    });
    const aCat = (await service.categories(A))[0]!;

    expect(
      (
        await service.transactions(A, {
          accountId: 'acc-b',
          categoryId: bCat.id,
        })
      ).edges,
    ).toEqual([]);
    await expect(
      service.updateTransaction(A, bTx.id, { note: 'hacked' }),
    ).rejects.toMatchObject(code('TRANSACTION_NOT_FOUND'));
    expect(await service.bulkCategorize(A, [bTx.id], aCat.id)).toBe(0);
    await expect(
      service.bulkCategorize(A, [bTx.id], bCat.id),
    ).rejects.toMatchObject(code('CATEGORY_NOT_FOUND'));
    await expect(
      service.updateCategory(A, bUser.id, { name: 'y' }),
    ).rejects.toMatchObject(code('CATEGORY_NOT_FOUND'));
    await expect(service.deleteCategory(A, bUser.id)).rejects.toMatchObject(
      code('CATEGORY_NOT_FOUND'),
    );
    await expect(
      service.insertMany(A, [row(2, { accountId: 'acc-b' })]),
    ).rejects.toMatchObject(code('ACCOUNT_NOT_FOUND'));
    await expect(
      service.insertMany(A, [row(3, { categoryId: bCat.id })]),
    ).rejects.toMatchObject(code('CATEGORY_NOT_FOUND'));
    expect(bTx).toMatchObject({ note: null, categoryId: null });
  });
});

describe('LedgerResolver', () => {
  it('exposes the SPEC §7 operations, with no householdId argument anywhere', async () => {
    const app = await NestFactory.createApplicationContext(
      GraphQLSchemaBuilderModule,
      { logger: false },
    );
    const sdl = printSchema(
      await app.get(GraphQLSchemaFactory).create([LedgerResolver]),
    );
    await app.close();
    for (const op of [
      'transactions(filter: TransactionFilterInput, after: String, first: Int): TransactionConnection!',
      'categories: [Category!]!',
      'createCategory(input: CreateCategoryInput!): Category!',
      'updateCategory(id: ID!, input: UpdateCategoryInput!): Category!',
      'deleteCategory(id: ID!): Boolean!',
      'updateTransaction(id: ID!, input: UpdateTransactionInput!): Transaction!',
      'bulkCategorize(ids: [ID!]!, categoryId: ID): Int!',
      'amount: Money!',
    ])
      expect(sdl).toContain(op);
    expect(sdl.toLowerCase()).not.toContain('householdid');
  });

  it('delegates with the tenant from context', () => {
    const s = {
      transactions: vi.fn(),
      categories: vi.fn(),
      createCategory: vi.fn(),
      updateCategory: vi.fn(),
      deleteCategory: vi.fn(),
      updateTransaction: vi.fn(),
      bulkCategorize: vi.fn(),
    };
    const r = new LedgerResolver(s as unknown as LedgerService);
    r.transactions(A);
    r.transactions(A, { text: 't' }, 'c', 5);
    r.categories(A);
    r.createCategory(A, { name: 'n', kind: 'expense', color: '#000000' });
    r.updateCategory(A, 'i', {});
    r.deleteCategory(A, 'i');
    r.updateTransaction(A, 'i', { note: 'n' });
    r.bulkCategorize(A, ['i']);
    r.bulkCategorize(A, ['i'], 'c');
    expect(s.transactions).toHaveBeenNthCalledWith(
      1,
      A,
      {},
      undefined,
      undefined,
    );
    expect(s.transactions).toHaveBeenNthCalledWith(2, A, { text: 't' }, 'c', 5);
    expect(s.bulkCategorize).toHaveBeenNthCalledWith(1, A, ['i'], null);
    expect(s.bulkCategorize).toHaveBeenNthCalledWith(2, A, ['i'], 'c');
    expect(s.categories).toHaveBeenCalledWith(A);
    expect(s.createCategory).toHaveBeenCalled();
    expect(s.updateCategory).toHaveBeenCalledWith(A, 'i', {});
    expect(s.deleteCategory).toHaveBeenCalledWith(A, 'i');
    expect(s.updateTransaction).toHaveBeenCalledWith(A, 'i', { note: 'n' });
  });
});

describe('LedgerModule', () => {
  it('wires the service from options (nothing connects until first use)', async () => {
    const url = 'postgresql://unused:unused@127.0.0.1:1/unused';
    const accountsModule = AccountsModule.registerAsync({
      useFactory: () => ({ databaseUrl: url }),
    });
    const app = await NestFactory.createApplicationContext(
      {
        module: class TestRoot {},
        imports: [
          MessagingModule.forRoot({ url: 'amqp://unused:unused@127.0.0.1:1' }),
          LedgerModule.registerAsync({
            imports: [accountsModule],
            useFactory: () => ({ databaseUrl: url }),
          }),
        ],
      },
      { logger: false },
    );
    expect(app.get(LedgerService)).toBeInstanceOf(LedgerService);
    await app.close();
  });
});
