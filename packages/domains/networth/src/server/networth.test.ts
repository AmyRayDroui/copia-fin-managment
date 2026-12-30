import 'reflect-metadata';
import type { BalancesService, LedgerService } from '@hl/ledger/server';
import { assertTenantIsolation } from '@hl/tenancy/server';
import { NestFactory } from '@nestjs/core';
import {
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import { printSchema } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import { NetWorthModule } from './networth.module.js';
import {
  NetWorthRepository,
  type HoldingData,
  type HoldingView,
  type ValuationView,
} from './networth.repository.js';
import { NetWorthResolver } from './networth.resolver.js';
import { NetWorthService } from './networth.service.js';

class MemoryRepo extends NetWorthRepository {
  rows: (HoldingView & { hh: string })[] = [];
  private n = 0;
  private find(hh: string, id: string) {
    return this.rows.find((r) => r.id === id && r.hh === hh);
  }
  async list(hh: string) {
    return this.rows.filter((r) => r.hh === hh);
  }
  async create(hh: string, data: HoldingData, first: ValuationView) {
    const id = `h${++this.n}`;
    this.rows.push({ ...data, id, hh, closedOn: null, valuations: [first] });
    return id;
  }
  async update(hh: string, id: string, patch: Partial<HoldingView>) {
    const row = this.find(hh, id);
    return Boolean(row && Object.assign(row, patch));
  }
  async delete(hh: string, id: string) {
    const row = this.find(hh, id);
    this.rows = this.rows.filter((r) => r !== row);
    return Boolean(row);
  }
  async saveValuation(hh: string, id: string, v: ValuationView) {
    const row = this.find(hh, id)!;
    row.valuations = [
      v,
      ...row.valuations.filter((x) => x.date !== v.date),
    ].sort((a, b) => b.date.localeCompare(a.date));
  }
  async deleteValuation(hh: string, id: string, date: string) {
    const row = this.find(hh, id);
    const before = row?.valuations.length ?? 0;
    if (row) row.valuations = row.valuations.filter((v) => v.date !== date);
    return (row?.valuations.length ?? 0) < before;
  }
}

const A = { householdId: 'hh-a' };
const B = { householdId: 'hh-b' };
const code = (c: string) => ({ extensions: { code: c } });
const flat = { kind: 'property', name: ' Flat ' };
const first = { date: '2026-03-10', value: 1_500_000 };
const setup = (
  balances: { accountId: string; day: string; balance: number }[] = [],
) => {
  const on = vi.fn(async (_t: unknown, days: string[]) =>
    balances.filter((b) => days.includes(b.day)),
  );
  return new NetWorthService(
    new MemoryRepo(),
    { on } as unknown as BalancesService,
    { accountIds: async () => ['bank'] } as unknown as LedgerService,
  );
};

describe('NetWorthService: holdings', () => {
  it('creates, renames, values, closes, reopens and deletes', async () => {
    const s = setup();
    const { id } = await s.create(A, flat, first);
    expect(await s.holdings(A)).toMatchObject([
      { name: 'Flat', kind: 'property', closedOn: null, valuations: [first] },
    ]);
    const later = { date: '2026-06-01', value: 1_550_000 };
    expect((await s.recordValuation(A, id, later)).valuations).toEqual([
      later,
      first,
    ]);
    expect((await s.deleteValuation(A, id, later.date)).valuations).toEqual([
      first,
    ]);
    expect(
      await s.update(A, id, { kind: 'other_asset', name: 'Plot' }),
    ).toMatchObject({ kind: 'other_asset', name: 'Plot' });
    expect((await s.close(A, id, '2026-07-01')).closedOn).toBe('2026-07-01');
    expect((await s.close(A, id, null)).closedOn).toBeNull();
    expect(await s.delete(A, id)).toBe(true);
    expect(await s.holdings(A)).toEqual([]);
  });

  it('refuses what makes no sense', async () => {
    const s = setup();
    const bad = code('INVALID_HOLDING');
    for (const [input, v] of [
      [{ ...flat, name: ' ' }, first],
      [{ ...flat, name: 'x'.repeat(101) }, first],
      [{ ...flat, kind: 'yacht' }, first],
      [flat, { ...first, value: -1 }],
      [flat, { ...first, value: Number.NaN }],
      [flat, { ...first, date: '2026-02-30' }],
    ] as const)
      await expect(s.create(A, input, v)).rejects.toMatchObject(bad);
    const { id } = await s.create(A, flat, first);
    await expect(async () => s.close(A, id, 'soon')).rejects.toMatchObject(bad);
  });

  it('keeps households apart', async () => {
    const s = setup();
    await assertTenantIsolation({
      tenants: [A, B],
      seed: async (t) => void (await s.create(t, flat, first)),
      list: async (t) =>
        (await s.holdings(t)).map(() => ({ householdId: t.householdId })),
    });
    const [{ id }] = (await s.holdings(A)) as [HoldingView];
    for (const call of [
      () => s.update(B, id, flat),
      () => s.close(B, id, '2026-07-01'),
      () => s.delete(B, id),
      () => s.recordValuation(B, id, first),
      () => s.deleteValuation(B, id, first.date),
    ])
      await expect(call()).rejects.toMatchObject(code('HOLDING_NOT_FOUND'));
    await expect(s.assertAccount(A, 'foreign')).rejects.toMatchObject(
      code('ACCOUNT_NOT_FOUND'),
    );
    await expect(s.assertAccount(A, 'bank')).resolves.toBeUndefined();
  });
});

describe('NetWorthService: history', () => {
  it('starts at the first month with anything in it, and carries values over', async () => {
    const s = setup([
      { accountId: 'bank', day: '2026-02-28', balance: 1000 },
      { accountId: 'bank', day: '2026-03-31', balance: 1200 },
      { accountId: 'card', day: '2026-03-31', balance: -300 },
      { accountId: 'bank', day: '2026-04-30', balance: 1200 },
    ]);
    await s.create(A, flat, first);
    expect(await s.history(A, '2025-12', '2026-04')).toEqual([
      { month: '2026-02', assets: 1000, debts: 0, net: 1000 },
      { month: '2026-03', assets: 1_501_200, debts: 300, net: 1_500_900 },
      { month: '2026-04', assets: 1_501_200, debts: 0, net: 1_501_200 },
    ]);
    expect(await setup().history(A, '2025-12', '2026-04')).toEqual([]);
  });

  it.each([
    ['2026-04', '2026-03'],
    ['2026-13', '2026-14'],
    ['x', '2026-03'],
    ['2020-01', '2026-01'],
  ])('refuses %s to %s', async (from, to) => {
    await expect(setup().history(A, from, to)).rejects.toMatchObject(
      code('INVALID_FILTER'),
    );
  });

  it('values accounts and open holdings by id', async () => {
    const s = setup([{ accountId: 'bank', day: '2026-04-30', balance: 5 }]);
    const { id } = await s.create(A, flat, first);
    const sold = await s.create(A, flat, first);
    await s.close(A, sold.id, '2026-04-01');
    expect(await s.values(A, '2026-04-30')).toEqual(
      new Map([
        ['bank', 5],
        [id, 1_500_000],
      ]),
    );
  });
});

describe('NetWorthResolver', () => {
  it('exposes net worth with no householdId argument', async () => {
    const app = await NestFactory.createApplicationContext(
      GraphQLSchemaBuilderModule,
      { logger: false },
    );
    const sdl = printSchema(
      await app.get(GraphQLSchemaFactory).create([NetWorthResolver]),
    );
    await app.close();
    for (const op of [
      'holdings: [Holding!]!',
      'netWorth(fromMonth: String!, toMonth: String!): [NetWorthPoint!]!',
      'closeHolding(id: ID!, on: String): Holding!',
    ])
      expect(sdl).toContain(op);
    expect(sdl.toLowerCase()).not.toContain('householdid');
  });

  it('delegates with the tenant from context', () => {
    const service = Object.fromEntries(
      [
        'holdings',
        'history',
        'create',
        'update',
        'recordValuation',
        'deleteValuation',
        'close',
        'delete',
      ].map((k) => [k, vi.fn()]),
    );
    const r = new NetWorthResolver(service as unknown as NetWorthService);
    r.holdings(A);
    r.netWorth(A, '2026-01', '2026-02');
    r.createHolding(A, flat, first);
    r.updateHolding(A, 'h', flat);
    r.recordValuation(A, 'h', first);
    r.deleteValuation(A, 'h', first.date);
    r.closeHolding(A, 'h');
    r.deleteHolding(A, 'h');
    for (const fn of Object.values(service)) {
      expect(fn).toHaveBeenCalledOnce();
      expect(fn.mock.calls[0]![0]).toBe(A);
    }
    expect(service['close']).toHaveBeenCalledWith(A, 'h', null);
  });
});

it('the module exports the service', () => {
  const m = NetWorthModule.registerAsync({
    useFactory: () => ({ databaseUrl: 'postgresql://x' }),
  });
  expect(m.exports).toEqual([NetWorthService]);
});
