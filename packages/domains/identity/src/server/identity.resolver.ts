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
}

@ObjectType('Member')
export class MemberType {
  @Field(() => ID) id!: string;
  @Field(() => ID) userId!: string;
  @Field(() => String) role!: string;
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
