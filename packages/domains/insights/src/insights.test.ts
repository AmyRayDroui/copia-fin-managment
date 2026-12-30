import 'reflect-metadata';
import type { LedgerService } from '@hl/ledger/server';
import type { RealtimeService } from '@hl/realtime/server';
import { assertTenantIsolation } from '@hl/tenancy/server';
import { NestFactory } from '@nestjs/core';
import {
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import { printSchema } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import { SUMMARY_CHANGED } from './shared/index.js';
import { InsightsModule } from './server/insights.module.js';
import {
  InsightsResolver,
  summaryChangedPayload,
} from './server/insights.resolver.js';
import { InsightsService } from './server/insights.service.js';

const A = { householdId: 'hh-a' };
const B = { householdId: 'hh-b' };

// Fake ledger: totals per month key (from date), per household.
const setup = (
  data: Record<
    string,
    { categoryId: string | null; total: number; count: number }[]
  >,
) => {
  const aggregateByCategory = vi.fn(
    async (_t: unknown, r: { from: string }) => data[r.from.slice(0, 7)] ?? [],
  );
  const ledger = {
    categories: vi.fn(async () => [
      { id: 'food', kind: 'expense' },
      { id: 'pay', kind: 'income' },
    ]),
    aggregateByCategory,
    countTransfers: vi.fn(async () => 3),
  };
  return {
    ledger,
    aggregateByCategory,
    service: new InsightsService(ledger as unknown as LedgerService),
  };
};

describe('InsightsService', () => {
  it('summarizes income, expense, net, categories and a 6-month trend (oldest first)', async () => {
    const { service, ledger, aggregateByCategory } = setup({
      '2026-01': [{ categoryId: 'food', total: -0.1, count: 1 }],
      '2026-03': [
        { categoryId: 'pay', total: 1000.1, count: 1 },
        { categoryId: 'food', total: -0.2, count: 2 },
        { categoryId: null, total: 5.5, count: 1 }, // uncategorized inflow -> income
        { categoryId: 'gone', total: -1.1, count: 1 }, // unknown category -> by sign
      ],
      '2026-02': [{ categoryId: 'food', total: 30, count: 1 }], // refunds exceed spend
    });
    const s = await service.monthSummary(A, '2026-03');
    expect(aggregateByCategory).toHaveBeenCalledTimes(6);
    expect(s.trend.map((t) => t.month)).toEqual([
      '2025-10',
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
      '2026-03',
    ]);
    expect(s).toMatchObject({
      month: '2026-03',
      income: 1005.6,
      expense: 1.3,
      net: 1004.3,
      transfersLeftOut: 3,
    });
    expect(ledger.countTransfers).toHaveBeenCalledExactlyOnceWith(A, {
      from: '2026-03-01',
      to: '2026-03-31',
    });
    expect(s.byCategory).toEqual([
      { categoryId: 'pay', kind: 'income', total: 1000.1, count: 1 },
      { categoryId: 'food', kind: 'expense', total: 0.2, count: 2 },
      { categoryId: null, kind: 'income', total: 5.5, count: 1 },
      { categoryId: 'gone', kind: 'expense', total: 1.1, count: 1 },
    ]);
    expect(s.trend[3]).toEqual({
      month: '2026-01',
      income: 0,
      expense: 0.1,
      net: -0.1,
    });
    expect(s.trend[4]).toEqual({
      month: '2026-02',
      income: 0,
      expense: -30,
      net: 30,
    });
    expect(s.trend[0]).toEqual({
      month: '2025-10',
      income: 0,
      expense: 0,
      net: 0,
    });
    expect(s.trend[5]).not.toHaveProperty('byCategory');
  });

  it('rejects an invalid month', async () => {
    await expect(
      setup({}).service.monthSummary(A, '2026-3'),
    ).rejects.toMatchObject({
      extensions: { code: 'INVALID_MONTH' },
    });
  });

  it('isolates households (kernel harness)', async () => {
    const { service, ledger } = setup({});
    ledger.aggregateByCategory.mockImplementation(
      async (t: unknown, r: { from: string }) =>
        r.from === '2026-03-01'
          ? [
              {
                categoryId: 'pay',
                total: (t as typeof A).householdId === 'hh-a' ? 1 : 2,
                count: 1,
              },
            ]
          : [],
    );
    const sums = new Map<string, number>();
    await assertTenantIsolation({
      tenants: [A, B],
      seed: async (t) =>
        void sums.set(
          t.householdId,
          (await service.monthSummary(t, '2026-03')).income,
        ),
      list: async (t) =>
        sums.get(t.householdId) === (t === A ? 1 : 2)
          ? [{ householdId: t.householdId }]
          : [],
    });
  });
});

const realtime = { subscribe: vi.fn() };
const resolver = (service: unknown) =>
  new InsightsResolver(
    service as InsightsService,
    realtime as unknown as RealtimeService,
  );

describe('InsightsResolver', () => {
  it('exposes monthSummary with no householdId argument', async () => {
    const app = await NestFactory.createApplicationContext(
      GraphQLSchemaBuilderModule,
      { logger: false },
    );
    const sdl = printSchema(
      await app.get(GraphQLSchemaFactory).create([InsightsResolver]),
    );
    await app.close();
    expect(sdl).toContain('monthSummary(month: String!): MonthSummary!');
    expect(sdl.toLowerCase()).not.toContain('householdid');
  });

  it('exposes summaryChanged, scoped to the caller tenant', () => {
    resolver({}).summaryChanged(A);
    expect(realtime.subscribe).toHaveBeenCalledWith(A, SUMMARY_CHANGED);
    expect(summaryChangedPayload()).toEqual({ changed: true });
  });

  it('delegates with the tenant from context', () => {
    const service = { monthSummary: vi.fn() };
    resolver(service).monthSummary(A, '2026-03');
    expect(service.monthSummary).toHaveBeenCalledWith(A, '2026-03');
  });
});

describe('InsightsModule', () => {
  it('registers with the service exported', () => {
    expect(InsightsModule.register({ imports: [] }).exports).toContain(
      InsightsService,
    );
  });
});
