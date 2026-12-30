import type { RealtimeService } from '@hl/realtime/server';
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
  users = new Map<
    string,
    UserView & { clerkUserId: string; active?: string }
  >();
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
      user = {
        id: this.id('u'),
        clerkUserId,
        locale: 'en',
        displayName: null,
      };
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
    const active = mine.find((m) => m.householdId === user.active);
    return {
      userId: user.id,
      householdId: (active ?? mine.at(-1)!).householdId,
    };
  }
  async findUser(id: string) {
    const u = this.users.get(id);
    return u ? this.view(u) : null;
  }
  private view = (u: UserView): UserView => ({
    id: u.id,
    locale: u.locale,
    displayName: u.displayName,
  });
  async findHousehold(id: string): Promise<HouseholdView | null> {
    const members = this.members
      .filter((m) => m.householdId === id)
      .map((m) => ({
        ...m,
        displayName: this.users.get(m.userId)?.displayName ?? null,
      }));
    return members.length ? { id, members } : null;
  }
  async householdsOf(userId: string) {
    const mine = this.members.filter((m) => m.userId === userId);
    return Promise.all(
      mine.map(async (m) => (await this.findHousehold(m.householdId))!),
    );
  }
  async setActiveHousehold(userId: string, householdId: string) {
    if (!(await this.roleOf(userId, householdId))) return false;
    this.users.get(userId)!.active = householdId;
    return true;
  }
  async makeOwner(householdId: string, memberId: string) {
    const m = this.members.find(
      (x) => x.id === memberId && x.householdId === householdId,
    );
    if (m) m.role = 'owner';
    return Boolean(m);
  }
  async removeMember(householdId: string, memberId: string) {
    const all = this.members.filter((m) => m.householdId === householdId);
    const m = all.find((x) => x.id === memberId);
    if (!m) return 'NOT_FOUND' as const;
    if (
      m.role === 'owner' &&
      all.filter((x) => x.role === 'owner').length === 1
    )
      return 'LAST_OWNER' as const;
    this.members.splice(this.members.indexOf(m), 1);
    return null;
  }
  async deleteHousehold(householdId: string, userId: string) {
    if ((await this.roleOf(userId, householdId)) !== 'owner') return null;
    const all = this.members.filter((m) => m.householdId === householdId);
    this.members = this.members.filter((m) => m.householdId !== householdId);
    return all.map((m) => m.userId);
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
    this.users.get(userId)!.active = inv.householdId;
    return inv.householdId;
  }
  async setLocale(userId: string, locale: string) {
    const u = this.users.get(userId)!;
    u.locale = locale;
    return this.view(u);
  }
  async setDisplayName(userId: string, displayName: string | null) {
    const u = this.users.get(userId)!;
    u.displayName = displayName;
    return this.view(u);
  }
}

const setup = () => {
  const repo = new MemoryRepo();
  const auth = new FakeAuthProvider('secret', 'test');
  const realtime = { disconnect: vi.fn(async () => {}) };
  const service = new IdentityService(
    auth,
    repo,
    realtime as unknown as RealtimeService,
  );
  /** Signs in again: what the user's next request would see. */
  const login = (sub: string) => service.authenticate(auth.sign(sub));
  /** An owner and a member who joined through an invite. */
  const pair = async () => {
    const owner = await login('owner');
    const own = await login('guest'); // the guest's personal household
    const { token } = await service.inviteMember(owner);
    await service.acceptInvite(own, token);
    const guest = await login('guest');
    const memberOf = async (t: AuthTenant) =>
      (await service.household(owner)).members.find(
        (m) => m.userId === t.userId,
      )!;
    realtime.disconnect.mockClear();
    return { owner, own, guest, memberOf };
  };
  return { repo, auth, service, realtime, login, pair };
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
    expect(await service.me(t)).toEqual({
      id: t.userId,
      locale: 'en',
      displayName: null,
    });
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

describe('switching households', () => {
  it('joining keeps the own household, and switching moves between them', async () => {
    const { service, realtime, login, pair } = setup();
    const { owner, own, guest } = await pair();
    expect(guest.householdId).toBe(owner.householdId);
    expect((await service.myHouseholds(guest)).map((h) => h.id)).toEqual([
      own.householdId,
      owner.householdId,
    ]);
    const back = await service.switchHousehold(guest, own.householdId);
    expect(back.id).toBe(own.householdId);
    expect((await login('guest')).householdId).toBe(own.householdId);
    // sockets still on the previous household are closed; re-selecting the current one closes nothing
    expect(realtime.disconnect).toHaveBeenCalledExactlyOnceWith(guest);
    await service.switchHousehold(own, own.householdId);
    expect(realtime.disconnect).toHaveBeenCalledOnce();
  });

  it('refuses a household the user is not a member of', async () => {
    const { service, login, pair } = setup();
    const { own, guest } = await pair();
    const owner = await login('owner');
    for (const id of [own.householdId, 'nope'])
      await expect(service.switchHousehold(owner, id)).rejects.toMatchObject({
        extensions: { code: 'HOUSEHOLD_NOT_FOUND' },
      });
    expect(await login('guest')).toEqual(guest);
  });
});

describe('members', () => {
  const refused = (code: string) => ({ extensions: { code } });

  it('an owner removes a member, who lands in their own household', async () => {
    const { service, realtime, login, pair } = setup();
    const { owner, own, guest, memberOf } = await pair();
    const { id } = await memberOf(guest);
    expect((await service.removeMember(owner, id)).members).toHaveLength(1);
    expect(realtime.disconnect).toHaveBeenCalledExactlyOnceWith(guest);
    expect(await service.isMember(guest)).toBe(false);
    expect((await login('guest')).householdId).toBe(own.householdId);
    await expect(service.removeMember(owner, id)).rejects.toMatchObject(
      refused('MEMBER_NOT_FOUND'),
    );
  });

  it('members cannot remove or promote anyone, and owners cannot be removed', async () => {
    const { service, pair } = setup();
    const { owner, guest, memberOf } = await pair();
    const { id: ownerId } = await memberOf(owner);
    const { id: guestId } = await memberOf(guest);
    for (const attempt of [
      service.removeMember(guest, ownerId),
      service.makeOwner(guest, guestId),
      service.removeMember(owner, ownerId),
    ])
      await expect(attempt).rejects.toMatchObject(refused('FORBIDDEN'));
  });

  it('the last owner cannot leave until someone else is an owner', async () => {
    const { service, login, pair } = setup();
    const { owner, guest, memberOf } = await pair();
    await expect(service.leaveHousehold(owner)).rejects.toMatchObject(
      refused('LAST_OWNER'),
    );
    await expect(service.makeOwner(owner, 'nope')).rejects.toMatchObject(
      refused('MEMBER_NOT_FOUND'),
    );
    await service.makeOwner(owner, (await memberOf(guest)).id);
    expect(await service.leaveHousehold(owner)).toBe(true);
    // no household left: the next request starts a fresh one
    const fresh = await login('owner');
    expect(fresh.householdId).not.toBe(owner.householdId);
    await expect(service.leaveHousehold(owner)).rejects.toMatchObject(
      refused('MEMBER_NOT_FOUND'),
    );
  });

  it('an owner deletes the household for everyone, with the word typed out', async () => {
    const { service, login, pair, realtime } = setup();
    const { owner, own, guest } = await pair();
    for (const word of ['', 'delete', 'yes'])
      await expect(service.deleteHousehold(owner, word)).rejects.toMatchObject(
        refused('CONFIRMATION_REQUIRED'),
      );
    await expect(
      service.deleteHousehold(guest, 'DELETE'),
    ).rejects.toMatchObject(refused('FORBIDDEN'));
    expect(realtime.disconnect).not.toHaveBeenCalled();
    expect(await service.deleteHousehold(owner, 'DELETE')).toBe(true);
    expect(realtime.disconnect.mock.calls).toEqual([
      [{ householdId: owner.householdId, userId: owner.userId }],
      [{ householdId: owner.householdId, userId: guest.userId }],
    ]);
    expect((await login('guest')).householdId).toBe(own.householdId);
    expect((await login('owner')).householdId).not.toBe(owner.householdId);
  });

  it('shows display names to the other members; an empty name clears it', async () => {
    const { service, pair } = setup();
    const { owner, guest, memberOf } = await pair();
    await service.updateDisplayName(guest, '  Noa \n Demo ');
    expect((await memberOf(guest)).displayName).toBe('Noa Demo');
    expect((await service.updateDisplayName(guest, '  ')).displayName).toBe(
      null,
    );
    await expect(
      service.updateDisplayName(owner, 'x'.repeat(61)),
    ).rejects.toMatchObject(refused('INVALID_DISPLAY_NAME'));
  });
});

describe('updateLocale', () => {
  it('accepts registry locales and rejects others', async () => {
    const { auth, service } = setup();
    const t = await service.authenticate(auth.sign('c'));
    expect(await service.updateLocale(t, 'he')).toMatchObject({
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

  it('keeps a tenant set at WS connect while the user is still a member', async () => {
    const authenticate = vi.fn();
    const isMember = vi.fn(async () => true);
    const guard = new AuthGuard({
      authenticate,
      isMember,
    } as unknown as IdentityService);
    const tenant = { userId: 'u', householdId: 'h' };
    const viaSocket = ctxOf({ tenant, viaSocket: true });
    expect(await guard.canActivate(viaSocket)).toBe(true);
    isMember.mockResolvedValue(false);
    await expect(guard.canActivate(viaSocket)).rejects.toMatchObject({
      extensions: { code: 'UNAUTHENTICATED' },
    });
    // a later field of one HTTP request reuses the tenant that request authenticated
    expect(await guard.canActivate(ctxOf({ tenant }))).toBe(true);
    expect(isMember).toHaveBeenCalledTimes(2);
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
    const svc = new IdentityService(
      new Stub(),
      new MemoryRepo(),
      {} as unknown as RealtimeService,
    );
    expect((await svc.authenticate('anything')).userId).toBeTruthy();
  });
});
