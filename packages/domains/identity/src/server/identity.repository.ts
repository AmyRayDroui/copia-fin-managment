import type { AuthTenant } from './auth.js';

export type Role = 'owner' | 'member';
export interface UserView {
  id: string;
  locale: string;
}
export interface HouseholdView {
  id: string;
  members: { id: string; userId: string; role: Role }[];
}

/** The thin persistence boundary of identity (Prisma implementation in prisma-identity.repository). */
export abstract class IdentityRepository {
  /** Finds or creates (idempotently, race-safe) the user, its personal household and owner membership. */
  abstract provision(clerkUserId: string): Promise<AuthTenant>;
  abstract findUser(id: string): Promise<UserView | null>;
  abstract findHousehold(id: string): Promise<HouseholdView | null>;
  abstract roleOf(userId: string, householdId: string): Promise<Role | null>;
  abstract createInvite(invite: {
    householdId: string;
    invitedById: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<void>;
  /** Atomically consumes a valid, unused, unexpired invite and adds the member. Returns the household id, or null. */
  abstract acceptInvite(
    tokenHash: string,
    userId: string,
    now: Date,
  ): Promise<string | null>;
  abstract setLocale(userId: string, locale: string): Promise<UserView>;
}
