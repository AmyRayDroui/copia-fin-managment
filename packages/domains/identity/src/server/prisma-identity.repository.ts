import type { PrismaClient } from '@hl/db';
import type { OnModuleDestroy } from '@nestjs/common';
import type { AuthTenant } from './auth.js';
import {
  IdentityRepository,
  type HouseholdView,
  type Role,
  type UserView,
} from './identity.repository.js';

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

  /** The user's current household is their most recently joined one. */
  private async tenantOf(
    db: Pick<PrismaClient, 'member'>,
    clerkUserId: string,
  ): Promise<AuthTenant | null> {
    return db.member.findFirst({
      where: { user: { clerkUserId } },
      orderBy: { createdAt: 'desc' },
      select: { userId: true, householdId: true },
    });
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
      select: { id: true, locale: true },
    });
  }

  findHousehold(id: string): Promise<HouseholdView | null> {
    return this.db.household.findUnique({
      where: { id },
      select: {
        id: true,
        members: {
          select: { id: true, userId: true, role: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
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
      return invite.householdId;
    });
  }

  setLocale(userId: string, locale: string): Promise<UserView> {
    return this.db.user.update({
      where: { id: userId },
      data: { locale },
      select: { id: true, locale: true },
    });
  }
}
