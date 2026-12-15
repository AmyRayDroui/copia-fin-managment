import { isLocale } from '@hl/i18n';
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

const fail = (code: string) => new GraphQLError(code, { extensions: { code } });
const hash = (token: string) =>
  createHash('sha256').update(token).digest('hex');

@Injectable()
export class IdentityService {
  constructor(
    @Inject(AuthProvider) private readonly auth: AuthProvider,
    @Inject(IdentityRepository) private readonly repo: IdentityRepository,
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

  /** Returns the raw token once; only its hash is stored. */
  async inviteMember(tenant: AuthTenant) {
    if ((await this.repo.roleOf(tenant.userId, tenant.householdId)) !== 'owner')
      throw fail('FORBIDDEN');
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
    return (await this.repo.findHousehold(householdId))!;
  }

  updateLocale(tenant: AuthTenant, locale: string): Promise<UserView> {
    if (!isLocale(locale)) throw fail('INVALID_LOCALE');
    return this.repo.setLocale(tenant.userId, locale);
  }
}
