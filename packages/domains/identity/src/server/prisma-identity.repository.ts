import { deleteHouseholdRows, type PrismaClient } from '@hl/db';
import type { OnModuleDestroy } from '@nestjs/common';
import type { AuthTenant } from './auth.js';
import {
  IdentityRepository,
  type HouseholdView,
  type RemovalRefused,
  type Role,
  type UserView,
} from './identity.repository.js';

const userSelect = { id: true, locale: true, displayName: true } as const;
const householdSelect = {
  id: true,
  members: {
    select: {
      id: true,
      userId: true,
      role: true,
      user: { select: { displayName: true } },
    },
    orderBy: { createdAt: 'asc' },
  },
} as const;

const toHousehold = (h: {
  id: string;
  members: {
    id: string;
    userId: string;
    role: Role;
    user: { displayName: string | null };
  }[];
}): HouseholdView => ({
  id: h.id,
  members: h.members.map(({ user, ...m }) => ({
    ...m,
    displayName: user.displayName,
  })),
});

// Covered by identity.int.test.ts (real Postgres), not by the unit run.
export class PrismaIdentityRepository
  extends IdentityRepository
  implements OnModuleDestroy
{
  constructor(private readonly db: PrismaClient) {
    super();
  }

  onModuleDestroy() {
    return this.db.$disconnect();
  }

  /** The household the user switched to while they are still in it, else the one they joined last. */
  private async tenantOf(
    db: Pick<PrismaClient, 'user'>,
    clerkUserId: string,
  ): Promise<AuthTenant | null> {
    const user = await db.user.findUnique({
      where: { clerkUserId },
      select: {
        id: true,
        activeHouseholdId: true,
        memberships: {
          select: { householdId: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    const ids = user?.memberships.map((m) => m.householdId) ?? [];
    const householdId =
      ids.find((id) => id === user!.activeHouseholdId) ?? ids[0];
    return householdId ? { userId: user!.id, householdId } : null;
  }

  async provision(clerkUserId: string): Promise<AuthTenant> {
    const existing = await this.tenantOf(this.db, clerkUserId);
    if (existing) return existing;
    return this.db.$transaction(async (tx) => {
      // Prisma's upsert is not atomic (racing first requests hit the unique index), so use a real
      // ON CONFLICT; DO UPDATE also locks the row until commit, which serializes concurrent
      // first requests: the loser waits, then sees the winner's membership.
      const [user] = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO "User" ("id", "clerkUserId", "updatedAt")
        VALUES (gen_random_uuid()::text, ${clerkUserId}, now())
        ON CONFLICT ("clerkUserId") DO UPDATE SET "clerkUserId" = EXCLUDED."clerkUserId"
        RETURNING "id"`;
      const found = await this.tenantOf(tx, clerkUserId);
      if (found) return found;
      const household = await tx.household.create({
        data: { members: { create: { userId: user!.id, role: 'owner' } } },
      });
      return { userId: user!.id, householdId: household.id };
    });
  }

  findUser(id: string): Promise<UserView | null> {
    return this.db.user.findUnique({
      where: { id },
      select: userSelect,
    });
  }

  async findHousehold(id: string): Promise<HouseholdView | null> {
    const row = await this.db.household.findUnique({
      where: { id },
      select: householdSelect,
    });
    return row && toHousehold(row);
  }

  async householdsOf(userId: string): Promise<HouseholdView[]> {
    const rows = await this.db.member.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: { household: { select: householdSelect } },
    });
    return rows.map((r) => toHousehold(r.household));
  }

  async setActiveHousehold(
    userId: string,
    householdId: string,
  ): Promise<boolean> {
    const { count } = await this.db.user.updateMany({
      where: { id: userId, memberships: { some: { householdId } } },
      data: { activeHouseholdId: householdId },
    });
    return count > 0;
  }

  async makeOwner(householdId: string, memberId: string): Promise<boolean> {
    const { count } = await this.db.member.updateMany({
      where: { id: memberId, householdId },
      data: { role: 'owner' },
    });
    return count > 0;
  }

  removeMember(
    householdId: string,
    memberId: string,
  ): Promise<RemovalRefused | null> {
    return this.db.$transaction(async (tx) => {
      // Two owners leaving at once must not both see the other one still there.
      await tx.$queryRaw`SELECT 1 FROM "Household" WHERE "id" = ${householdId} FOR UPDATE`;
      const member = await tx.member.findFirst({
        where: { id: memberId, householdId },
      });
      if (!member) return 'NOT_FOUND';
      if (
        member.role === 'owner' &&
        (await tx.member.count({ where: { householdId, role: 'owner' } })) === 1
      )
        return 'LAST_OWNER';
      await tx.member.delete({ where: { id: memberId } });
      return null;
    });
  }

  deleteHousehold(
    householdId: string,
    userId: string,
  ): Promise<string[] | null> {
    return this.db.$transaction(
      async (tx) => {
        // Nobody joins or leaves while it is being deleted.
        await tx.$queryRaw`SELECT 1 FROM "Household" WHERE "id" = ${householdId} FOR UPDATE`;
        const members = await tx.member.findMany({ where: { householdId } });
        if (!members.some((m) => m.userId === userId && m.role === 'owner'))
          return null;
        await deleteHouseholdRows(tx, householdId);
        await tx.household.delete({ where: { id: householdId } });
        return members.map((m) => m.userId);
      },
      { timeout: 60_000 },
    );
  }

  async roleOf(userId: string, householdId: string): Promise<Role | null> {
    const m = await this.db.member.findUnique({
      where: { userId_householdId: { userId, householdId } },
      select: { role: true },
    });
    return m?.role ?? null;
  }

  async createInvite(invite: {
    householdId: string;
    invitedById: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<void> {
    await this.db.invite.create({ data: invite });
  }

  acceptInvite(
    tokenHash: string,
    userId: string,
    now: Date,
  ): Promise<string | null> {
    return this.db.$transaction(async (tx) => {
      // The household before the invite, the order in which deleting it locks them.
      await tx.$queryRaw`
        SELECT 1 FROM "Household" h JOIN "Invite" i ON i."householdId" = h."id"
        WHERE i."tokenHash" = ${tokenHash} FOR KEY SHARE OF h`;
      const claimed = await tx.invite.updateMany({
        where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claimed.count === 0) return null;
      const invite = await tx.invite.findUniqueOrThrow({
        where: { tokenHash },
      });
      await tx.member.upsert({
        where: {
          userId_householdId: { userId, householdId: invite.householdId },
        },
        create: { userId, householdId: invite.householdId, role: 'member' },
        update: {},
      });
      await tx.user.update({
        where: { id: userId },
        data: { activeHouseholdId: invite.householdId },
      });
      return invite.householdId;
    });
  }

  setLocale(userId: string, locale: string): Promise<UserView> {
    return this.db.user.update({
      where: { id: userId },
      data: { locale },
      select: userSelect,
    });
  }

  setDisplayName(
    userId: string,
    displayName: string | null,
  ): Promise<UserView> {
    return this.db.user.update({
      where: { id: userId },
      data: { displayName },
      select: userSelect,
    });
  }
}
