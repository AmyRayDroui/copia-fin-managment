import { isLocale } from '@hl/i18n';
import { RealtimeService } from '@hl/realtime/server';
import { DELETE_CONFIRMATION } from '../shared/index.js';
import { Inject, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { GraphQLError } from 'graphql';
import { AuthProvider, unauthenticated, type AuthTenant } from './auth.js';
import {
  IdentityRepository,
  type HouseholdView,
  type UserView,
} from './identity.repository.js';

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_DISPLAY_NAME = 60;

const fail = (code: string) => new GraphQLError(code, { extensions: { code } });
const hash = (token: string) =>
  createHash('sha256').update(token).digest('hex');

@Injectable()
export class IdentityService {
  constructor(
    @Inject(AuthProvider) private readonly auth: AuthProvider,
    @Inject(IdentityRepository) private readonly repo: IdentityRepository,
    @Inject(RealtimeService) private readonly realtime: RealtimeService,
  ) {}

  /** Verifies the token and JIT-provisions the user on first sight. Used by HTTP and WS alike. */
  async authenticate(token: string | undefined): Promise<AuthTenant> {
    if (!token) throw unauthenticated();
    let externalId: string;
    try {
      ({ externalId } = await this.auth.verify(token));
    } catch {
      throw unauthenticated();
    }
    return this.repo.provision(externalId);
  }

  async me(tenant: AuthTenant): Promise<UserView> {
    return (
      (await this.repo.findUser(tenant.userId)) ??
      Promise.reject(unauthenticated())
    );
  }

  async household(tenant: AuthTenant): Promise<HouseholdView> {
    return (
      (await this.repo.findHousehold(tenant.householdId)) ??
      Promise.reject(unauthenticated())
    );
  }

  myHouseholds(tenant: AuthTenant): Promise<HouseholdView[]> {
    return this.repo.householdsOf(tenant.userId);
  }

  /** A socket keeps the tenant it connected with, so each operation on it asks whether that still holds. */
  async isMember(tenant: AuthTenant): Promise<boolean> {
    return (await this.repo.roleOf(tenant.userId, tenant.householdId)) !== null;
  }

  /** For domains that depend on identity, too. */
  async requireOwner(tenant: AuthTenant): Promise<void> {
    if ((await this.repo.roleOf(tenant.userId, tenant.householdId)) !== 'owner')
      throw fail('FORBIDDEN');
  }

  /** From the next request on, everything the user sees belongs to the other household. */
  async switchHousehold(
    tenant: AuthTenant,
    householdId: string,
  ): Promise<HouseholdView> {
    if (!(await this.repo.setActiveHousehold(tenant.userId, householdId)))
      throw fail('HOUSEHOLD_NOT_FOUND');
    if (householdId !== tenant.householdId)
      await this.realtime.disconnect(tenant);
    return this.household({ ...tenant, householdId });
  }

  /** Hands over (or shares) ownership: an owner can only leave while there is another one. */
  async makeOwner(
    tenant: AuthTenant,
    memberId: string,
  ): Promise<HouseholdView> {
    await this.requireOwner(tenant);
    if (!(await this.repo.makeOwner(tenant.householdId, memberId)))
      throw fail('MEMBER_NOT_FOUND');
    return this.household(tenant);
  }

  /** Owners remove members; another owner has to leave by themselves. */
  async removeMember(
    tenant: AuthTenant,
    memberId: string,
  ): Promise<HouseholdView> {
    await this.requireOwner(tenant);
    const member = (await this.household(tenant)).members.find(
      (m) => m.id === memberId,
    );
    if (!member) throw fail('MEMBER_NOT_FOUND');
    if (member.role === 'owner') throw fail('FORBIDDEN');
    await this.remove(tenant.householdId, member);
    return this.household(tenant);
  }

  /** The user's own data in other households is untouched; without another one they get a fresh one. */
  async leaveHousehold(tenant: AuthTenant): Promise<boolean> {
    const me = (await this.household(tenant)).members.find(
      (m) => m.userId === tenant.userId,
    );
    if (!me) throw fail('MEMBER_NOT_FOUND');
    await this.remove(tenant.householdId, me);
    return true;
  }

  /**
   * Everything in the household, for every member and for good. Each of them gets a fresh one (or
   * another one they are in) with their next request.
   */
  async deleteHousehold(
    tenant: AuthTenant,
    confirmation: string,
  ): Promise<boolean> {
    if (confirmation !== DELETE_CONFIRMATION)
      throw fail('CONFIRMATION_REQUIRED');
    const { householdId } = tenant;
    const users = await this.repo.deleteHousehold(householdId, tenant.userId);
    if (!users) throw fail('FORBIDDEN');
    for (const userId of users)
      await this.realtime.disconnect({ householdId, userId });
    return true;
  }

  private async remove(
    householdId: string,
    member: { id: string; userId: string },
  ): Promise<void> {
    const refused = await this.repo.removeMember(householdId, member.id);
    if (refused)
      throw fail(refused === 'NOT_FOUND' ? 'MEMBER_NOT_FOUND' : refused);
    await this.realtime.disconnect({ householdId, userId: member.userId });
  }

  /** Returns the raw token once; only its hash is stored. */
  async inviteMember(tenant: AuthTenant) {
    await this.requireOwner(tenant);
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
    await this.repo.createInvite({
      householdId: tenant.householdId,
      invitedById: tenant.userId,
      tokenHash: hash(token),
      expiresAt,
    });
    return { token, expiresAt };
  }

  async acceptInvite(
    tenant: AuthTenant,
    token: string,
  ): Promise<HouseholdView> {
    const householdId = await this.repo.acceptInvite(
      hash(token),
      tenant.userId,
      new Date(),
    );
    if (!householdId) throw fail('INVALID_INVITE');
    if (householdId !== tenant.householdId)
      await this.realtime.disconnect(tenant);
    return (await this.repo.findHousehold(householdId))!;
  }

  updateLocale(tenant: AuthTenant, locale: string): Promise<UserView> {
    if (!isLocale(locale)) throw fail('INVALID_LOCALE');
    return this.repo.setLocale(tenant.userId, locale);
  }

  /** An empty name clears it. */
  async updateDisplayName(
    tenant: AuthTenant,
    displayName: string,
  ): Promise<UserView> {
    const name = displayName.replace(/\s+/g, ' ').trim();
    if (name.length > MAX_DISPLAY_NAME) throw fail('INVALID_DISPLAY_NAME');
    return this.repo.setDisplayName(tenant.userId, name || null);
  }
}
