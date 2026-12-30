import 'reflect-metadata';
import type { LedgerService } from '@hl/ledger/server';
import { assertTenantIsolation } from '@hl/tenancy/server';
import { NestFactory } from '@nestjs/core';
import {
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import { printSchema } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import {
  inKindDirection,
  isMonth,
  monthRange,
  shiftMonth,
} from './shared/index.js';
import { BudgetingModule } from './server/budgeting.module.js';
import {
  BudgetingRepository,
  type BudgetView,
} from './server/budgeting.repository.js';
import { BudgetingResolver } from './server/budgeting.resolver.js';
import { BudgetingService } from './server/budgeting.service.js';

class MemoryRepo extends BudgetingRepository {
  rows: (BudgetView & { householdId: string })[] = [];
  async upsert(hh: string, categoryId: string, month: string, planned: number) {
    const row = this.rows.find(
      (r) =>
        r.householdId === hh &&
        r.categoryId === categoryId &&
        r.month === month,
    );
    if (row) row.planned = planned;
    else this.rows.push({ householdId: hh, categoryId, month, planned });
    return { categoryId, month, planned };
  }
  async deleteByCategory(hh: string, categoryId: string) {
    this.rows = this.rows.filter(
      (r) => r.householdId !== hh || r.categoryId !== categoryId,
    );
  }
  async list(hh: string, month: string) {
    return this.rows
      .filter((r) => r.householdId === hh && r.month === month)
      .map(({ categoryId, month, planned }) => ({
        categoryId,
        month,
        planned,
      }));
  }
}

const A = { householdId: 'hh-a' };
const B = { householdId: 'hh-b' };
const code = (c: string) => ({ extensions: { code: c } });

const setup = () => {
  const repo = new MemoryRepo();
  const aggregateByCategory = vi.fn(async () => [
    { categoryId: 'food', total: -150.1, count: 3 },
    { categoryId: 'pay', total: 1000, count: 1 },
    { categoryId: 'refunded', total: 20, count: 1 },
    { categoryId: null, total: -5, count: 1 },
  ]);
  const ledger = {
    categories: vi.fn(async () => [
      { id: 'food', kind: 'expense' },
      { id: 'pay', kind: 'income' },
      { id: 'refunded', kind: 'expense' },
      { id: 'idle', kind: 'expense' },
    ]),
    aggregateByCategory,
  };
  return {
    repo,
    ledger,
    service: new BudgetingService(repo, ledger as unknown as LedgerService),
  };
};

describe('month helpers', () => {
  it('validates YYYY-MM', () => {
    for (const ok of ['2026-01', '2026-12', '1999-06'])
      expect(isMonth(ok)).toBe(true);
    for (const bad of [
      '2026-13',
      '2026-00',
      '2026-1',
      '26-01',
      '2026-01-01',
      '',
      'abcd-ef',
    ])
      expect(isMonth(bad)).toBe(false);
  });
  it('gives first and last day, leap years and year ends included', () => {
    expect(monthRange('2026-01')).toEqual({
      from: '2026-01-01',
      to: '2026-01-31',
    });
    expect(monthRange('2026-02').to).toBe('2026-02-28');
    expect(monthRange('2028-02').to).toBe('2028-02-29');
    expect(monthRange('2100-02').to).toBe('2100-02-28');
    expect(monthRange('2026-04').to).toBe('2026-04-30');
    expect(monthRange('2026-12').to).toBe('2026-12-31');
  });
  it('shifts across year boundaries', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-03', -5)).toBe('2025-10');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-05', 0)).toBe('2026-05');
  });
  it('points amounts in the direction of the kind (no negative zero)', () => {
    expect(inKindDirection('expense', -10)).toBe(10);
    expect(inKindDirection('expense', 4)).toBe(-4);
    expect(Object.is(inKindDirection('expense', 0), 0)).toBe(true);
    expect(inKindDirection('income', 7)).toBe(7);
  });
});

describe('BudgetingService', () => {
  it('drops the budgets of a deleted category, in that household only', async () => {
    const { service, repo, ledger } = setup();
    const registerCleanup = vi.fn();
    Object.assign(ledger, { registerCleanup });
    service.onModuleInit();
    for (const t of [A, B])
      for (const categoryId of ['food', 'pay'])
        await repo.upsert(t.householdId, categoryId, '2026-03', 1);
    await registerCleanup.mock.calls[0]![0].categoryDeleted(A, 'food');
    expect(repo.rows.map((r) => [r.householdId, r.categoryId])).toEqual([
      ['hh-a', 'pay'],
      ['hh-b', 'food'],
      ['hh-b', 'pay'],
    ]);
  });

  it('upserts one budget per category and month, and returns the line', async () => {
    const { service, repo, ledger } = setup();
    const first = await service.setBudget(A, {
      categoryId: 'food',
      month: '2026-03',
      planned: 200,
    });
    expect(first).toEqual({
      categoryId: 'food',
      month: '2026-03',
      planned: 200,
      actual: 150.1,
      remaining: 49.9,
    });
    await service.setBudget(A, {
      categoryId: 'food',
      month: '2026-03',
      planned: 300,
    });
    expect(repo.rows).toHaveLength(1);
    expect(repo.rows[0]!.planned).toBe(300);
    expect(ledger.aggregateByCategory).toHaveBeenCalledWith(A, {
      from: '2026-03-01',
      to: '2026-03-31',
    });
  });

  it('computes planned vs actual with expense, income, refund and idle categories', async () => {
    const { service } = setup();
    for (const [categoryId, planned] of [
      ['food', 100],
      ['pay', 900],
      ['refunded', 50],
      ['idle', 10],
    ] as const)
      await service.setBudget(A, { categoryId, month: '2026-03', planned });
    const lines = await service.budgets(A, '2026-03');
    const by = Object.fromEntries(lines.map((l) => [l.categoryId, l]));
    expect(by['food']).toMatchObject({ actual: 150.1, remaining: -50.1 }); // over budget
    expect(by['pay']).toMatchObject({ actual: 1000, remaining: -100 });
    expect(by['refunded']).toMatchObject({ actual: -20, remaining: 70 }); // refund reduces spend
    expect(by['idle']).toMatchObject({ actual: 0, remaining: 10 });
    expect(await service.budgets(A, '2026-04')).toEqual([]);
  });

  it('skips budgets whose category was deleted', async () => {
    const { service, repo } = setup();
    await repo.upsert('hh-a', 'gone', '2026-03', 5);
    expect(await service.budgets(A, '2026-03')).toEqual([]);
  });

  it.each([
    [{ categoryId: 'food', month: '2026-3', planned: 1 }, 'INVALID_MONTH'],
    [{ categoryId: 'food', month: '2026-13', planned: 1 }, 'INVALID_MONTH'],
    [
      { categoryId: 'food', month: '2026-03', planned: 1.005 },
      'INVALID_BUDGET',
    ],
    [
      { categoryId: 'food', month: '2026-03', planned: Number.NaN },
      'INVALID_BUDGET',
    ],
    [{ categoryId: 'food', month: '2026-03', planned: -1 }, 'INVALID_BUDGET'],
    [{ categoryId: 'food', month: '2026-03', planned: 1e12 }, 'INVALID_BUDGET'],
    [
      { categoryId: 'nope', month: '2026-03', planned: 1 },
      'CATEGORY_NOT_FOUND',
    ],
  ])('rejects %j', async (input, c) => {
    await expect(setup().service.setBudget(A, input)).rejects.toMatchObject(
      code(c),
    );
  });

  it('rejects an invalid month on read', async () => {
    await expect(setup().service.budgets(A, 'March')).rejects.toMatchObject(
      code('INVALID_MONTH'),
    );
  });

  it('isolates households (kernel harness)', async () => {
    const { service } = setup();
    await assertTenantIsolation({
      tenants: [A, B],
      seed: async (t) =>
        void (await service.setBudget(t, {
          categoryId: 'food',
          month: '2026-03',
          planned: 1,
        })),
      list: async (t) =>
        (await service.budgets(t, '2026-03')).map(() => ({
          householdId: t.householdId,
        })),
    });
  });
});

describe('BudgetingResolver', () => {
  it('exposes budgets + setBudget with no householdId argument', async () => {
    const app = await NestFactory.createApplicationContext(
      GraphQLSchemaBuilderModule,
      { logger: false },
    );
    const sdl = printSchema(
      await app.get(GraphQLSchemaFactory).create([BudgetingResolver]),
    );
    await app.close();
    for (const op of [
      'budgets(month: String!): [BudgetLine!]!',
      'setBudget(input: SetBudgetInput!): BudgetLine!',
    ])
      expect(sdl).toContain(op);
    expect(sdl.toLowerCase()).not.toContain('householdid');
  });

  it('delegates with the tenant from context', () => {
    const service = { budgets: vi.fn(), setBudget: vi.fn() };
    const r = new BudgetingResolver(service as unknown as BudgetingService);
    const input = { categoryId: 'c', month: '2026-03', planned: 1 };
    r.budgets(A, '2026-03');
    r.setBudget(A, input);
    expect(service.budgets).toHaveBeenCalledWith(A, '2026-03');
    expect(service.setBudget).toHaveBeenCalledWith(A, input);
  });
});

describe('BudgetingModule', () => {
  it('registers with the service exported', () => {
    const m = BudgetingModule.registerAsync({
      useFactory: () => ({ databaseUrl: 'postgresql://x' }),
    });
    expect(m.exports).toContain(BudgetingService);
  });
});
