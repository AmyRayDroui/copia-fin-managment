import { createPrismaClient, type PrismaClient } from '@hl/db';
import type { RealtimeService } from '@hl/realtime/server';
import { assertTenantIsolation } from '@hl/tenancy/server';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakeAuthProvider } from './fake-auth.provider.js';
import { IdentityService } from './identity.service.js';
import { PrismaIdentityRepository } from './prisma-identity.repository.js';

describe('identity (real Postgres via testcontainers)', () => {
  let pg: StartedPostgreSqlContainer;
  let db: PrismaClient;
  let service: IdentityService;
  const auth = new FakeAuthProvider('int-secret', 'test');
  const login = (sub: string) => service.authenticate(auth.sign(sub));

  beforeAll(async () => {
    pg = await new PostgreSqlContainer('postgres:18-alpine').start();
    // Apply the real migrations, exactly as `pnpm migrate:deploy` does.
    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: new URL('../../../../db', import.meta.url),
      env: { ...process.env, DATABASE_URL: pg.getConnectionUri() },
      stdio: 'pipe',
    });
    db = createPrismaClient(pg.getConnectionUri());
    service = new IdentityService(auth, new PrismaIdentityRepository(db), {
      disconnect: async () => {},
    } as unknown as RealtimeService);
  }, 180_000);

  afterAll(async () => {
    await db?.$disconnect();
    await pg?.stop();
  });

  it('provisions once even when the first requests race', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => login('clerk_race')),
    );
    expect(new Set(results.map((r) => r.householdId)).size).toBe(1);
    expect(await db.user.count({ where: { clerkUserId: 'clerk_race' } })).toBe(
      1,
    );
    expect(
      await db.member.count({ where: { userId: results[0]!.userId } }),
    ).toBe(1);
    const h = await service.household(results[0]!);
    expect(h.members.map((m) => m.role)).toEqual(['owner']);
  });

  it('runs the invite flow: hashed token, single use, owner only', async () => {
    const owner = await login('clerk_owner');
    const guest = await login('clerk_guest');
    const { token } = await service.inviteMember(owner);

    const stored = await db.invite.findMany({
      where: { householdId: owner.householdId },
    });
    expect(stored).toHaveLength(1);
    expect(stored[0]!.tokenHash).not.toBe(token);
    expect(stored[0]!.tokenHash).toMatch(/^[0-9a-f]{64}$/);

    // concurrent accepts of one token: exactly one wins
    const outcomes = await Promise.allSettled([
      service.acceptInvite(guest, token),
      service.acceptInvite(guest, token),
    ]);
    expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    expect((await login('clerk_guest')).householdId).toBe(owner.householdId);
    await expect(
      service.inviteMember(await login('clerk_guest')),
    ).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });
    const h = await service.household(owner);
    expect(h.members.map((m) => m.role).sort()).toEqual(['member', 'owner']);
  });

  /** An owner and a guest who joined; returns the guest's personal household too. */
  const joined = async (name: string) => {
    const owner = await login(`${name}_owner`);
    const own = await login(`${name}_guest`);
    const { token } = await service.inviteMember(owner);
    await service.acceptInvite(own, token);
    return { owner, own, guest: await login(`${name}_guest`) };
  };

  it('join, switch back and see the original household; a foreign id is refused', async () => {
    const { owner, own, guest } = await joined('switch');
    expect(guest.householdId).toBe(owner.householdId);
    expect(
      (await service.myHouseholds(guest)).map((h) => h.members.length),
    ).toEqual([1, 2]);
    await service.switchHousehold(guest, own.householdId);
    expect(await login('switch_guest')).toEqual(own);
    await expect(
      service.switchHousehold(owner, own.householdId),
    ).rejects.toMatchObject({ extensions: { code: 'HOUSEHOLD_NOT_FOUND' } });
    expect((await login('switch_owner')).householdId).toBe(owner.householdId);
  });

  it('users from before switching existed stay in the household they joined last', async () => {
    const { owner } = await joined('legacy');
    await db.user.updateMany({ data: { activeHouseholdId: null } });
    expect((await login('legacy_guest')).householdId).toBe(owner.householdId);
  });

  it('a removed member falls back to their own household, never the old one', async () => {
    const { owner, own, guest } = await joined('remove');
    await service.updateDisplayName(guest, 'Noa');
    const member = (await service.household(owner)).members[1]!;
    expect(member).toMatchObject({ role: 'member', displayName: 'Noa' });
    await service.removeMember(owner, member.id);
    expect(await service.isMember(guest)).toBe(false);
    expect((await login('remove_guest')).householdId).toBe(own.householdId);
  });

  it('two owners leaving at the same time: one stays', async () => {
    const { owner, guest } = await joined('leave');
    const member = (await service.household(owner)).members[1]!;
    await service.makeOwner(owner, member.id);
    const outcomes = await Promise.allSettled([
      service.leaveHousehold(owner),
      service.leaveHousehold(guest),
    ]);
    expect(outcomes.map((o) => o.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(
      await db.member.count({ where: { householdId: owner.householdId } }),
    ).toBe(1);
  });

  /** A row in every table a household has something in. */
  const fill = async (householdId: string, invitedById: string) => {
    const hh = { householdId };
    const day = new Date('2026-01-31');
    const name = 'demo';
    const account = () =>
      db.account.create({
        data: { ...hh, name, type: 'bank', currency: 'ILS' },
      });
    const [{ id: accountId }, { id: other }] = [
      await account(),
      await account(),
    ];
    const category = (parentId?: string) =>
      db.category.create({
        data: { ...hh, name, kind: 'expense', color: '#000000', parentId },
      });
    const { id: parentId } = await category();
    const { id: categoryId } = await category(parentId);
    const row = {
      ...hh,
      accountId,
      date: day,
      amount: '-5',
      currency: 'ILS',
      description: name,
    };
    const { id: transactionId } = await db.transaction.create({
      data: { ...row, categoryId, dedupeKey: '1' },
    });
    await db.transaction.create({
      data: {
        ...row,
        kind: 'transfer',
        counterpartAccountId: other,
        dedupeKey: '2',
      },
    });
    await db.balanceCheck.create({
      data: { ...hh, accountId, date: day, balance: '1' },
    });
    await db.dismissedSuggestion.create({ data: { ...hh, key: 'k' } });
    await db.dismissedBillSuggestion.create({ data: { ...hh, key: 'k' } });
    await db.rule.create({
      data: { ...hh, match: 'contains', pattern: 'x', categoryId, priority: 1 },
    });
    await db.budget.create({
      data: { ...hh, categoryId, month: '2026-01', planned: '1' },
    });
    await db.importJob.create({ data: { ...hh, accountId } });
    await db.bill.create({
      data: {
        ...hh,
        name,
        accountId,
        categoryId,
        expectedAmount: '5',
        everyMonths: 1,
        dayOfMonth: 31,
        startsOn: day,
        occurrences: { create: { ...hh, dueDate: day, transactionId } },
      },
    });
    const { id: linkedHoldingId } = await db.holding.create({
      data: {
        ...hh,
        name,
        kind: 'savings',
        valuations: { create: { ...hh, date: day, value: '1' } },
      },
    });
    await db.goal.create({
      data: {
        ...hh,
        name,
        target: '1',
        linkedHoldingId,
        contributions: { create: { ...hh, date: day, amount: '1' } },
      },
    });
    await db.goal.create({
      data: { ...hh, name, target: '1', linkedAccountId: accountId },
    });
    await db.pairingCode.create({
      data: { ...hh, codeHash: householdId, expiresAt: day },
    });
    const linkId = `link-${householdId}`;
    await db.connectionLink.create({
      data: {
        ...hh,
        id: linkId,
        peerUrl: 'https://chores.example',
        secretEncrypted: new Uint8Array(),
        draftAccountId: accountId,
        inbox: { create: { ...hh, eventId: 'e1' } },
        outbox: {
          create: { ...hh, id: linkId, type: 't', subject: 's', data: {} },
        },
      },
    });
    await db.invite.create({
      data: { ...hh, invitedById, tokenHash: householdId, expiresAt: day },
    });
  };
  /** Rows per table, from the catalog: a new table without a row in `fill` shows up as 0. */
  const rowsOf = async (householdId: string) => {
    const tables = await db.$queryRaw<{ name: string }[]>`
      SELECT table_name::text AS name FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name = 'householdId' ORDER BY 1`;
    const counts: Record<string, number> = {};
    for (const { name } of tables) {
      const [r] = await db.$queryRawUnsafe<{ n: number }[]>(
        `SELECT COUNT(*)::int AS n FROM "${name}" WHERE "householdId" = $1`,
        householdId,
      );
      counts[name] = r!.n;
    }
    return counts;
  };

  it('deletes a household from every table, and only that one', async () => {
    const { owner, own, guest } = await joined('gone');
    const stays = await login('stays');
    await fill(owner.householdId, owner.userId);
    await fill(stays.householdId, stays.userId);
    const before = await rowsOf(owner.householdId);
    const others = await rowsOf(stays.householdId);
    expect(Object.keys(before).length).toBeGreaterThan(15);
    expect(Object.entries(before).filter(([, n]) => n === 0)).toEqual([]);

    await expect(
      service.deleteHousehold(guest, 'DELETE'),
    ).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });
    expect(await rowsOf(owner.householdId)).toEqual(before);

    expect(await service.deleteHousehold(owner, 'DELETE')).toBe(true);
    expect(
      Object.values(await rowsOf(owner.householdId)).every((n) => n === 0),
    ).toBe(true);
    expect(await db.household.count({ where: { id: owner.householdId } })).toBe(
      0,
    );
    expect(await rowsOf(stays.householdId)).toEqual(others);
    // The guest is back in their own household; the owner starts over.
    expect((await login('gone_guest')).householdId).toBe(own.householdId);
    const fresh = await login('gone_owner');
    expect(fresh.userId).toBe(owner.userId);
    expect(fresh.householdId).not.toBe(owner.householdId);
  });

  it.each([1, 2, 3, 4, 5])(
    'deleting twice at once while someone joins leaves nothing behind (%d)',
    async (n) => {
      const owner = await login(`twice_owner_${n}`);
      const guest = await login(`twice_guest_${n}`);
      const { token } = await service.inviteMember(owner);
      const results = await Promise.allSettled([
        service.deleteHousehold(owner, 'DELETE'),
        service.deleteHousehold(owner, 'DELETE'),
        service.acceptInvite(guest, token),
      ]);
      expect(
        results.slice(0, 2).filter((r) => r.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        Object.values(await rowsOf(owner.householdId)).every((n) => n === 0),
      ).toBe(true);
      expect((await login(`twice_guest_${n}`)).householdId).toBe(
        guest.householdId,
      );
    },
  );

  it('rejects an expired invite', async () => {
    const owner = await login('clerk_owner2');
    const guest = await login('clerk_guest2');
    const { token } = await service.inviteMember(owner);
    await db.invite.updateMany({
      where: { householdId: owner.householdId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expect(service.acceptInvite(guest, token)).rejects.toMatchObject({
      extensions: { code: 'INVALID_INVITE' },
    });
  });

  it('updates the locale', async () => {
    const t = await login('clerk_locale');
    expect(await service.updateLocale(t, 'he')).toMatchObject({
      id: t.userId,
      locale: 'he',
    });
    expect((await service.me(t)).locale).toBe('he');
  });

  it('isolates households (kernel harness against the real repository)', async () => {
    const real = new Map<string, Awaited<ReturnType<typeof login>>>();
    await assertTenantIsolation({
      seed: async (t) => {
        real.set(t.householdId, await login(`clerk_iso_${t.householdId}`));
      },
      list: async (t) => {
        const h = await service.household(real.get(t.householdId)!);
        const name = [...real].find(([, v]) => v.householdId === h.id)![0];
        return h.members.map(() => ({ householdId: name }));
      },
    });
  });
});
