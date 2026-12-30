import { createPrismaClient, type PrismaClient } from '@hl/db';
import type { LedgerService } from '@hl/ledger/server';
import { assertTenantIsolation } from '@hl/tenancy/server';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CategorizationService } from './categorization.service.js';
import { PrismaCategorizationRepository } from './prisma-categorization.repository.js';

describe('categorization (real Postgres via testcontainers)', () => {
  let pg: StartedPostgreSqlContainer;
  let db: PrismaClient;
  let service: CategorizationService;
  const A = { householdId: 'hh-a' };
  const B = { householdId: 'hh-b' };
  const input = { match: 'contains', pattern: 'שופרסל', categoryId: 'c1' };

  beforeAll(async () => {
    pg = await new PostgreSqlContainer('postgres:18-alpine').start();
    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: new URL('../../../../db', import.meta.url),
      env: { ...process.env, DATABASE_URL: pg.getConnectionUri() },
      stdio: 'pipe',
    });
    db = createPrismaClient(pg.getConnectionUri());
    const ledger = {
      categories: async () => [{ id: 'c1' }],
      accountIds: async () => ['card'],
      transactions: async () => ({
        edges: [],
        pageInfo: { hasNextPage: false },
      }),
    };
    service = new CategorizationService(
      new PrismaCategorizationRepository(db),
      ledger as unknown as LedgerService,
    );
  }, 180_000);

  afterAll(async () => {
    await db?.$disconnect();
    await pg?.stop();
  });

  it('isolates households and orders rules by priority', async () => {
    await assertTenantIsolation({
      tenants: [A, B],
      seed: async (t) => {
        await service.create(t, { ...input, priority: 5 });
        await service.create(t, { ...input, pattern: 'x', priority: 1 });
      },
      list: async (t) =>
        (await service.list(t)).map(() => ({ householdId: t.householdId })),
    });
    expect((await service.list(A)).map((r) => r.priority)).toEqual([1, 5]);
  });

  it('never lets A update or delete B rules; updates and deletes inside A', async () => {
    const [b] = await service.list(B);
    await expect(
      service.update(A, b!.id, { priority: 9 }),
    ).rejects.toMatchObject({ extensions: { code: 'RULE_NOT_FOUND' } });
    await expect(service.delete(A, b!.id)).rejects.toMatchObject({
      extensions: { code: 'RULE_NOT_FOUND' },
    });
    const [a] = await service.list(A);
    expect((await service.update(A, a!.id, { priority: 7 })).priority).toBe(7);
    expect(await service.delete(A, a!.id)).toBe(true);
    expect(await db.rule.count({ where: { householdId: 'hh-b' } })).toBe(2);
  });

  it('a rule has exactly one target, in the database too', async () => {
    const [rule] = await service.list(A);
    expect(
      await service.update(A, rule!.id, { transferAccountId: 'card' }),
    ).toMatchObject({ categoryId: null, transferAccountId: 'card' });
    for (const data of [
      { categoryId: 'c1' },
      { categoryId: null, transferAccountId: null },
    ])
      await expect(
        db.rule.update({ where: { id: rule!.id }, data }),
      ).rejects.toThrow('Rule_one_target_check');
  });
});
