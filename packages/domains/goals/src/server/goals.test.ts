import 'reflect-metadata';
import type { NetWorthService } from '@hl/networth/server';
import { assertTenantIsolation } from '@hl/tenancy/server';
import { NestFactory } from '@nestjs/core';
import {
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import { GraphQLError, printSchema } from 'graphql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GoalsModule } from './goals.module.js';
import {
  GoalsRepository,
  type ContributionView,
  type GoalData,
  type GoalView,
} from './goals.repository.js';
import { GoalsResolver } from './goals.resolver.js';
import { GoalsService } from './goals.service.js';

class MemoryRepo extends GoalsRepository {
  rows: (GoalView & { hh: string })[] = [];
  private n = 0;
  private find(hh: string, id: string) {
    return this.rows.find((r) => r.id === id && r.hh === hh);
  }
  async list(hh: string) {
    return this.rows.filter((r) => r.hh === hh);
  }
  async create(hh: string, data: GoalData) {
    const id = `g${++this.n}`;
    this.rows.push({ ...data, id, hh, contributions: [] });
    return id;
  }
  async update(hh: string, id: string, data: GoalData) {
    const row = this.find(hh, id);
    return Boolean(row && Object.assign(row, data));
  }
  async delete(hh: string, id: string) {
    const row = this.find(hh, id);
    this.rows = this.rows.filter((r) => r !== row);
    return Boolean(row);
  }
  async addContribution(
    hh: string,
    goalId: string,
    data: Omit<ContributionView, 'id'>,
  ) {
    this.find(hh, goalId)!.contributions.push({ id: `c${++this.n}`, ...data });
  }
  async deleteContribution(hh: string, id: string) {
    const row = (await this.list(hh)).find((g) =>
      g.contributions.some((c) => c.id === id),
    );
    if (!row) return null;
    row.contributions = row.contributions.filter((c) => c.id !== id);
    return row.id;
  }
}

const A = { householdId: 'hh-a' };
const B = { householdId: 'hh-b' };
const code = (c: string) => ({ extensions: { code: c } });
const trip = { name: ' Trip ', target: 1000, targetDate: '2026-09-30' };
const setup = (values = new Map<string, number>()) => {
  const netWorth = {
    values: vi.fn(async () => values),
    holdings: vi.fn(async () => [
      { id: 'fund', kind: 'investment' },
      { id: 'loan', kind: 'loan' },
    ]),
    assertAccount: vi.fn(async (_t: unknown, id: string) => {
      if (id !== 'bank') throw new GraphQLError('x', code('ACCOUNT_NOT_FOUND'));
    }),
  };
  return {
    netWorth,
    service: new GoalsService(
      new MemoryRepo(),
      netWorth as unknown as NetWorthService,
    ),
  };
};

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-05-12T10:00:00Z'), toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('GoalsService', () => {
  it('adds up what was put aside and taken out', async () => {
    const { service, netWorth } = setup();
    const { id } = await service.create(A, trip);
    expect(await service.list(A)).toMatchObject([
      { name: 'Trip', saved: 0, neededPerMonth: 250 },
    ]);
    await service.addContribution(A, id, '2026-05-01', 700.1);
    const goal = await service.addContribution(A, id, '2026-05-02', -100.2);
    expect(goal).toMatchObject({ saved: 599.9, neededPerMonth: 100.03 });
    const back = await service.deleteContribution(A, goal.contributions[1]!.id);
    expect(back.saved).toBe(700.1);
    expect(netWorth.values).not.toHaveBeenCalled(); // nothing to follow
  });

  it('is done once it is met, with or without a date', async () => {
    const { service } = setup();
    const { id } = await service.create(A, { ...trip, targetDate: null });
    expect((await service.list(A))[0]!.neededPerMonth).toBeNull();
    expect(
      await service.addContribution(A, id, '2026-05-01', 1000),
    ).toMatchObject({ saved: 1000, neededPerMonth: 0 });
  });

  it('follows an account or a holding, and says when that has no value', async () => {
    const { service, netWorth } = setup(new Map([['bank', 400]]));
    const goal = await service.create(A, { ...trip, linkedAccountId: 'bank' });
    expect(goal).toMatchObject({ saved: 400, neededPerMonth: 150 });
    expect(netWorth.values).toHaveBeenCalledWith(A, '2026-05-31');
    await expect(
      service.addContribution(A, goal.id, '2026-05-01', 5),
    ).rejects.toMatchObject(code('GOAL_LINKED'));
    expect(
      await service.update(A, goal.id, { ...trip, linkedHoldingId: 'fund' }),
    ).toMatchObject({
      linkedAccountId: null,
      saved: null,
      neededPerMonth: null,
    });
  });

  it('refuses what makes no sense', async () => {
    const { service } = setup();
    for (const [over, why] of [
      [{ name: ' ' }, 'INVALID_GOAL'],
      [{ name: 'x'.repeat(101) }, 'INVALID_GOAL'],
      [{ target: 0 }, 'INVALID_GOAL'],
      [{ target: Number.NaN }, 'INVALID_GOAL'],
      [{ targetDate: '2026-02-30' }, 'INVALID_GOAL'],
      [{ linkedAccountId: 'bank', linkedHoldingId: 'fund' }, 'INVALID_GOAL'],
      [{ linkedHoldingId: 'loan' }, 'INVALID_GOAL'],
      [{ linkedHoldingId: 'foreign' }, 'HOLDING_NOT_FOUND'],
      [{ linkedAccountId: 'foreign' }, 'ACCOUNT_NOT_FOUND'],
    ] as const)
      await expect(
        service.create(A, { ...trip, ...over }),
      ).rejects.toMatchObject(code(why));
    const { id } = await service.create(A, trip);
    for (const [date, amount] of [
      ['x', 5],
      ['2026-05-01', 0],
      ['2026-05-01', Number.NaN],
    ] as const)
      await expect(
        service.addContribution(A, id, date, amount),
      ).rejects.toMatchObject(code('INVALID_GOAL'));
  });

  it('keeps households apart', async () => {
    const { service } = setup();
    await assertTenantIsolation({
      tenants: [A, B],
      seed: async (t) => void (await service.create(t, trip)),
      list: async (t) =>
        (await service.list(t)).map(() => ({ householdId: t.householdId })),
    });
    const [{ id }] = (await service.list(A)) as unknown as [GoalView];
    const { contributions } = await service.addContribution(
      A,
      id,
      '2026-05-01',
      5,
    );
    for (const call of [
      () => service.update(B, id, trip),
      () => service.delete(B, id),
      () => service.addContribution(B, id, '2026-05-01', 5),
      () => service.deleteContribution(B, contributions[0]!.id),
    ])
      await expect(call()).rejects.toMatchObject(code('GOAL_NOT_FOUND'));
    expect(await service.delete(A, id)).toBe(true);
    expect(await service.list(A)).toEqual([]);
  });
});

describe('GoalsResolver', () => {
  it('exposes goals with no householdId argument', async () => {
    const app = await NestFactory.createApplicationContext(
      GraphQLSchemaBuilderModule,
      { logger: false },
    );
    const sdl = printSchema(
      await app.get(GraphQLSchemaFactory).create([GoalsResolver]),
    );
    await app.close();
    expect(sdl).toContain('goals: [Goal!]!');
    expect(sdl).toContain('neededPerMonth: Money');
    expect(sdl.toLowerCase()).not.toContain('householdid');
  });

  it('delegates with the tenant from context', () => {
    const service = Object.fromEntries(
      [
        'list',
        'create',
        'update',
        'delete',
        'addContribution',
        'deleteContribution',
      ].map((k) => [k, vi.fn()]),
    );
    const r = new GoalsResolver(service as unknown as GoalsService);
    r.goals(A);
    r.createGoal(A, trip);
    r.updateGoal(A, 'g', trip);
    r.deleteGoal(A, 'g');
    r.addContribution(A, 'g', '2026-05-01', 5);
    r.deleteContribution(A, 'c');
    for (const fn of Object.values(service)) {
      expect(fn).toHaveBeenCalledOnce();
      expect(fn.mock.calls[0]![0]).toBe(A);
    }
  });
});

it('the module exports the service', () => {
  const m = GoalsModule.registerAsync({
    useFactory: () => ({ databaseUrl: 'postgresql://x' }),
  });
  expect(m.exports).toEqual([GoalsService]);
});
