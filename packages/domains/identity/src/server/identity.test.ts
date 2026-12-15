import { assertTenantIsolation } from '@hl/tenancy/server';
import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AuthProvider, type AuthTenant } from './auth.js';
import { AuthGuard } from './auth.guard.js';
import { FakeAuthProvider } from './fake-auth.provider.js';
import {
  IdentityRepository,
  type HouseholdView,
  type Role,
  type UserView,
} from './identity.repository.js';
import { IdentityService, INVITE_TTL_MS } from './identity.service.js';

/** In-memory stand-in for the Prisma repository. */
class MemoryRepo extends IdentityRepository {
  users = new Map<string, UserView & { clerkUserId: string }>();
  members: { id: string; userId: string; householdId: string; role: Role }[] =
    [];
  invites: {
    tokenHash: string;
    householdId: string;
    expiresAt: Date;
    usedAt?: Date;
  }[] = [];
  private n = 0;
  private id = (p: string) => `${p}${++this.n}`;

  async provision(clerkUserId: string): Promise<AuthTenant> {
    let user = [...this.users.values()].find(
      (u) => u.clerkUserId === clerkUserId,
    );
    if (!user) {
      user = { id: this.id('u'), clerkUserId, locale: 'en' };
      this.users.set(user.id, user);
    }
    const mine = this.members.filter((m) => m.userId === user.id);
    if (!mine.length) {
      mine.push({
        id: this.id('m'),
        userId: user.id,
        householdId: this.id('h'),
        role: 'owner',
      });
      this.members.push(mine[0]!);
    }
    return { userId: user.id, householdId: mine.at(-1)!.householdId };
  }
  async findUser(id: string) {
    const u = this.users.get(id);
    return u ? { id: u.id, locale: u.locale } : null;
  }
  async findHousehold(id: string): Promise<HouseholdView | null> {
    const members = this.members.filter((m) => m.householdId === id);
    return members.length ? { id, members } : null;
  }
  async roleOf(userId: string, householdId: string) {
    return (
      this.members.find(
        (m) => m.userId === userId && m.householdId === householdId,
      )?.role ?? null
    );
  }
  async createInvite(i: {
    householdId: string;
    tokenHash: string;
    expiresAt: Date;
  }) {
    this.invites.push(i);
  }
  async acceptInvite(tokenHash: string, userId: string, now: Date) {
    const inv = this.invites.find((i) => i.tokenHash === tokenHash);
    if (!inv || inv.usedAt || inv.expiresAt <= now) return null;
    inv.usedAt = now;
    this.members.push({
      id: this.id('m'),
      userId,
      householdId: inv.householdId,
      role: 'member',
    });
    return inv.householdId;
  }
  async setLocale(userId: string, locale: string) {
    const u = this.users.get(userId)!;
    u.locale = locale;
    return { id: u.id, locale };
  }
}

const setup = () => {
  const repo = new MemoryRepo();
  const auth = new FakeAuthProvider('secret', 'test');
  return { repo, auth, service: new IdentityService(auth, repo) };
};

describe('authenticate / JIT provisioning', () => {
  it('provisions a user, personal household and owner membership, once', async () => {
    const { repo, auth, service } = setup();
    const a = await service.authenticate(auth.sign('clerk_1'));
    const b = await service.authenticate(auth.sign('clerk_1'));
    expect(b).toEqual(a);
    expect(repo.users.size).toBe(1);
    expect(repo.members).toMatchObject([
      { userId: a.userId, householdId: a.householdId, role: 'owner' },
    ]);
  });

  it.each([undefined, '', 'garbage'])(
    'rejects token %j with UNAUTHENTICATED',
    async (t) => {
      const { service } = setup();
      await expect(service.authenticate(t)).rejects.toMatchObject({
        extensions: { code: 'UNAUTHENTICATED' },
      });
    },
  );

  it('does not mask provisioning failures as UNAUTHENTICATED', async () => {
    const { repo, auth, service } = setup();
    repo.provision = () => Promise.reject(new Error('db down'));
    await expect(service.authenticate(auth.sign('x'))).rejects.toThrow(
      'db down',
    );
  });
});

describe('me / household', () => {
  it('returns the caller; fails if the user vanished', async () => {
    const { auth, service } = setup();
    const t = await service.authenticate(auth.sign('c'));
    expect(await service.me(t)).toEqual({ id: t.userId, locale: 'en' });
    await expect(
      service.me({ userId: 'gone', householdId: 'x' }),
    ).rejects.toMatchObject({
      extensions: { code: 'UNAUTHENTICATED' },
    });
    await expect(
      service.household({ userId: 'gone', householdId: 'nope' }),
    ).rejects.toMatchObject({
      extensions: { code: 'UNAUTHENTICATED' },
    });
  });

  it('isolates households between tenants (kernel harness)', async () => {
    const { repo, service } = setup();
    const tenants = new Map<string, AuthTenant>();
    await assertTenantIsolation({
      seed: async (t) => {
        tenants.set(
          t.householdId,
          await repo.provision(`clerk-${t.householdId}`),
        );
      },
      list: async (t) => {
        // the harness tenant names are mapped onto the real provisioned tenants
        const real = tenants.get(t.householdId)!;
        const h = await service.household(real);
        return h.members.map(() => ({
          householdId: [...tenants].find(([, v]) => v.householdId === h.id)![0],
        }));
      },
    });
  });
});

describe('invites', () => {
  it('lets an owner invite; stores only the hash; the invitee joins once', async () => {
    const { repo, auth, service } = setup();
    const owner = await service.authenticate(auth.sign('owner'));
    const guest = await service.authenticate(auth.sign('guest'));
    const { token, expiresAt } = await service.inviteMember(owner);
    expect(JSON.stringify(repo.invites)).not.toContain(token);
    expect(repo.invites[0]!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(expiresAt.getTime() - Date.now()).toBeGreaterThan(
      INVITE_TTL_MS - 5000,
    );

    const joined = await service.acceptInvite(guest, token);
    expect(joined.id).toBe(owner.householdId);
    expect(joined.members.map((m) => m.role).sort()).toEqual([
      'member',
      'owner',
    ]);
    // the invitee's tenant is now the joined household
    expect((await service.authenticate(auth.sign('guest'))).householdId).toBe(
      owner.householdId,
    );
    await expect(service.acceptInvite(guest, token)).rejects.toMatchObject({
      extensions: { code: 'INVALID_INVITE' },
    });
  });

  it('forbids non-owners from inviting', async () => {
    const { auth, service } = setup();
    const owner = await service.authenticate(auth.sign('owner'));
    const guest = await service.authenticate(auth.sign('guest'));
    const { token } = await service.inviteMember(owner);
    await service.acceptInvite(guest, token);
    const asMember = await service.authenticate(auth.sign('guest'));
    await expect(service.inviteMember(asMember)).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });
  });

  it('rejects expired and unknown tokens', async () => {
    vi.useFakeTimers();
    try {
      const { auth, service } = setup();
      const owner = await service.authenticate(auth.sign('o', 10 * 24 * 3600));
      const guest = await service.authenticate(auth.sign('g', 10 * 24 * 3600));
      const { token } = await service.inviteMember(owner);
      await expect(
        service.acceptInvite(guest, 'unknown'),
      ).rejects.toMatchObject({
        extensions: { code: 'INVALID_INVITE' },
      });
      vi.advanceTimersByTime(INVITE_TTL_MS + 1000);
      await expect(service.acceptInvite(guest, token)).rejects.toMatchObject({
        extensions: { code: 'INVALID_INVITE' },
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('updateLocale', () => {
  it('accepts registry locales and rejects others', async () => {
    const { auth, service } = setup();
    const t = await service.authenticate(auth.sign('c'));
    expect(await service.updateLocale(t, 'he')).toEqual({
      id: t.userId,
      locale: 'he',
    });
    expect(() => service.updateLocale(t, 'xx')).toThrowError(
      expect.objectContaining({ extensions: { code: 'INVALID_LOCALE' } }),
    );
  });
});

describe('AuthGuard', () => {
  const ctxOf = (gql: object, type = 'graphql') =>
    ({
      getType: () => type,
      getClass: () => Object,
      getHandler: () => () => {},
      getArgs: () => [{}, {}, gql, {}],
      getArgByIndex: (i: number) => [{}, {}, gql, {}][i],
    }) as unknown as ExecutionContext;

  it('sets the tenant from a valid bearer token', async () => {
    const { auth, service } = setup();
    const gql: { req: object; tenant?: AuthTenant } = {
      req: { headers: { authorization: `Bearer ${auth.sign('c')}` } },
    };
    expect(await new AuthGuard(service).canActivate(ctxOf(gql))).toBe(true);
    expect(gql.tenant?.householdId).toBeTruthy();
  });

  it('rejects a bad token and passes anonymous requests through (TenantGuard stops those)', async () => {
    const { service } = setup();
    const guard = new AuthGuard(service);
    await expect(
      guard.canActivate(
        ctxOf({ req: { headers: { authorization: 'Bearer nope' } } }),
      ),
    ).rejects.toMatchObject({ extensions: { code: 'UNAUTHENTICATED' } });
    const anon: { tenant?: AuthTenant } = {};
    expect(await guard.canActivate(ctxOf({ req: { headers: {} } }))).toBe(true);
    expect(await guard.canActivate(ctxOf(anon))).toBe(true);
    expect(anon.tenant).toBeUndefined();
  });

  it('keeps a tenant already set at WS connect, and ignores non-GraphQL contexts', async () => {
    const authenticate = vi.fn();
    const guard = new AuthGuard({ authenticate } as unknown as IdentityService);
    const tenant = { userId: 'u', householdId: 'h' };
    expect(await guard.canActivate(ctxOf({ tenant }))).toBe(true);
    expect(await guard.canActivate(ctxOf({}, 'http'))).toBe(true);
    expect(authenticate).not.toHaveBeenCalled();
  });
});

describe('AuthProvider port', () => {
  it('is satisfied by any verify implementation', async () => {
    class Stub extends AuthProvider {
      async verify() {
        return { externalId: 'x' };
      }
    }
    const svc = new IdentityService(new Stub(), new MemoryRepo());
    expect((await svc.authenticate('anything')).userId).toBeTruthy();
  });
});
