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
