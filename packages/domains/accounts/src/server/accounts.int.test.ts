import { createPrismaClient, type PrismaClient } from '@hl/db';
import { assertTenantIsolation } from '@hl/tenancy/server';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AccountsService } from './accounts.service.js';
import { PrismaAccountsRepository } from './prisma-accounts.repository.js';

describe('accounts (real Postgres via testcontainers)', () => {
  let pg: StartedPostgreSqlContainer;
  let db: PrismaClient;
  let service: AccountsService;
  const A = { householdId: 'hh-a' };
  const B = { householdId: 'hh-b' };
  const input = { name: 'Main', type: 'bank', currency: 'ILS' };

  beforeAll(async () => {
    pg = await new PostgreSqlContainer('postgres:18-alpine').start();
    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: new URL('../../../../db', import.meta.url),
      env: { ...process.env, DATABASE_URL: pg.getConnectionUri() },
      stdio: 'pipe',
    });
    db = createPrismaClient(pg.getConnectionUri());
    service = new AccountsService(new PrismaAccountsRepository(db));
  }, 180_000);

  afterAll(async () => {
    await db?.$disconnect();
    await pg?.stop();
  });

  it('isolates households on read (kernel harness)', async () => {
    await assertTenantIsolation({
      tenants: [A, B],
      seed: async (t) => void (await service.create(t, input)),
      list: async (t) =>
        (await service.list(t)).map(() => ({ householdId: t.householdId })),
    });
    expect(await db.account.count()).toBe(2);
  });

  it('never lets A touch B rows (update, delete, assertOwned)', async () => {
    const [b] = await service.list(B);
    await expect(service.update(A, b!.id, { name: 'x' })).rejects.toMatchObject(
      {
        extensions: { code: 'ACCOUNT_NOT_FOUND' },
      },
    );
    await expect(service.delete(A, b!.id)).rejects.toMatchObject({
      extensions: { code: 'ACCOUNT_NOT_FOUND' },
    });
    await expect(service.assertOwned(A, [b!.id])).rejects.toMatchObject({
      extensions: { code: 'ACCOUNT_NOT_FOUND' },
    });
    expect((await service.list(B))[0]!.name).toBe('Main');
  });

  it('updates and deletes within the household', async () => {
    const a = await service.create(A, input);
    expect((await service.update(A, a.id, { name: 'Renamed' })).name).toBe(
      'Renamed',
    );
    expect(await service.delete(A, a.id)).toBe(true);
  });

  it('refuses a second currency next to existing accounts', async () => {
    const usd = { ...input, currency: 'USD' };
    await expect(service.create(A, usd)).rejects.toMatchObject({
      extensions: { code: 'CURRENCY_MISMATCH' },
    });
    // Data from before this rule stays editable, and can only move to the household's currency.
    const old = await db.account.create({
      data: { ...usd, type: 'bank', householdId: A.householdId },
    });
    expect((await service.update(A, old.id, usd)).currency).toBe('USD');
    expect((await service.update(A, old.id, input)).currency).toBe('ILS');
    await expect(service.update(A, old.id, usd)).rejects.toMatchObject({
      extensions: { code: 'CURRENCY_MISMATCH' },
    });
    await service.delete(A, old.id);
  });

  it('refuses to delete an account that still has transactions', async () => {
    const a = await service.create(A, input);
    await db.transaction.create({
      data: {
        householdId: A.householdId,
        accountId: a.id,
        date: new Date('2026-01-01'),
        amount: '-1.00',
        currency: 'ILS',
        description: 'x',
        dedupeKey: 'k',
      },
    });
    await expect(service.delete(A, a.id)).rejects.toMatchObject({
      extensions: { code: 'ACCOUNT_IN_USE' },
    });
  });
});
