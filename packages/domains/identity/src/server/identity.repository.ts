import type { AuthTenant } from './auth.js';

export type Role = 'owner' | 'member';
export interface UserView {
  id: string;
  locale: string;
  displayName: string | null;
}
export interface MemberView {
  id: string;
  userId: string;
  role: Role;
  displayName: string | null;
}
export interface HouseholdView {
  id: string;
  members: MemberView[];
}
/** Why a member could not be removed. */
export type RemovalRefused = 'NOT_FOUND' | 'LAST_OWNER';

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
  /** Every household the user belongs to, oldest membership first. */
  abstract householdsOf(userId: string): Promise<HouseholdView[]>;
  /** False when the user is not a member of it. */
  abstract setActiveHousehold(
    userId: string,
    householdId: string,
  ): Promise<boolean>;
  /** False when `memberId` is not in this household. */
  abstract makeOwner(householdId: string, memberId: string): Promise<boolean>;
  /** Removes a member unless they are the only owner; concurrent removals are serialized. */
  abstract removeMember(
    householdId: string,
    memberId: string,
  ): Promise<RemovalRefused | null>;
  /**
   * Deletes the household and everything in it, for an owner. The users who were in it, or null
   * when `userId` is not an owner.
   */
  abstract deleteHousehold(
    householdId: string,
    userId: string,
  ): Promise<string[] | null>;
  /**
   * Atomically consumes a valid, unused, unexpired invite, adds the member and makes the household
   * their active one. Returns the household id, or null.
   */
  abstract acceptInvite(
    tokenHash: string,
    userId: string,
    now: Date,
  ): Promise<string | null>;
  abstract setLocale(userId: string, locale: string): Promise<UserView>;
  abstract setDisplayName(
    userId: string,
    displayName: string | null,
  ): Promise<UserView>;
}
