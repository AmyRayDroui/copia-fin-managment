import { Tenant, TenantGuard } from '@hl/tenancy/server';
import { Inject, UseGuards } from '@nestjs/common';
import {
  Args,
  Field,
  ID,
  Mutation,
  ObjectType,
  Query,
  Resolver,
} from '@nestjs/graphql';
import type { AuthTenant } from './auth.js';
import { IdentityService } from './identity.service.js';

@ObjectType('User')
export class UserType {
  @Field(() => ID) id!: string;
  @Field(() => String) locale!: string;
  /** Shown to the other members of the household; null until set. */
  @Field(() => String, { nullable: true }) displayName!: string | null;
}

@ObjectType('Member')
export class MemberType {
  @Field(() => ID) id!: string;
  @Field(() => ID) userId!: string;
  @Field(() => String) role!: string;
  @Field(() => String, { nullable: true }) displayName!: string | null;
}

@ObjectType('Household')
export class HouseholdType {
  @Field(() => ID) id!: string;
  @Field(() => [MemberType]) members!: MemberType[];
}

@ObjectType('Invite')
export class InviteType {
  @Field(() => String) token!: string;
  @Field(() => Date) expiresAt!: Date;
}

// Every resolver reads the tenant from the context only, never from arguments.
@Resolver()
@UseGuards(TenantGuard)
export class IdentityResolver {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  @Query(() => UserType)
  me(@Tenant() t: AuthTenant) {
    return this.identity.me(t);
  }

  @Query(() => HouseholdType)
  household(@Tenant() t: AuthTenant) {
    return this.identity.household(t);
  }

  /** Every household the user belongs to; `household` is the current one. */
  @Query(() => [HouseholdType])
  myHouseholds(@Tenant() t: AuthTenant) {
    return this.identity.myHouseholds(t);
  }

  /** `id` only selects among the user's own memberships; it never widens access. */
  @Mutation(() => HouseholdType)
  switchHousehold(
    @Tenant() t: AuthTenant,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return this.identity.switchHousehold(t, id);
  }

  @Mutation(() => HouseholdType)
  makeOwner(
    @Tenant() t: AuthTenant,
    @Args('memberId', { type: () => ID }) memberId: string,
  ) {
    return this.identity.makeOwner(t, memberId);
  }

  @Mutation(() => HouseholdType)
  removeMember(
    @Tenant() t: AuthTenant,
    @Args('memberId', { type: () => ID }) memberId: string,
  ) {
    return this.identity.removeMember(t, memberId);
  }

  @Mutation(() => Boolean)
  leaveHousehold(@Tenant() t: AuthTenant) {
    return this.identity.leaveHousehold(t);
  }

  /** Owners only; `confirmation` is the word DELETE. There is no way back. */
  @Mutation(() => Boolean)
  deleteHousehold(
    @Tenant() t: AuthTenant,
    @Args('confirmation', { type: () => String }) confirmation: string,
  ) {
    return this.identity.deleteHousehold(t, confirmation);
  }

  @Mutation(() => UserType)
  updateDisplayName(
    @Tenant() t: AuthTenant,
    @Args('displayName', { type: () => String }) displayName: string,
  ) {
    return this.identity.updateDisplayName(t, displayName);
  }

  @Mutation(() => InviteType)
  inviteMember(@Tenant() t: AuthTenant) {
    return this.identity.inviteMember(t);
  }

  @Mutation(() => HouseholdType)
  acceptInvite(
    @Tenant() t: AuthTenant,
    @Args('token', { type: () => String }) token: string,
  ) {
    return this.identity.acceptInvite(t, token);
  }

  @Mutation(() => UserType)
  updateLocale(
    @Tenant() t: AuthTenant,
    @Args('locale', { type: () => String }) locale: string,
  ) {
    return this.identity.updateLocale(t, locale);
  }
}
