import { Tenant, TenantGuard, type TenantContext } from '@hl/tenancy/server';
import { Inject, UseGuards } from '@nestjs/common';
import {
  Args,
  Field,
  ID,
  InputType,
  Mutation,
  ObjectType,
  Query,
  Resolver,
} from '@nestjs/graphql';
import { AccountsService } from './accounts.service.js';

@ObjectType('Account')
export class AccountObject {
  @Field(() => ID) id!: string;
  @Field(() => String) name!: string;
  @Field(() => String) type!: string;
  @Field(() => String) currency!: string;
  @Field(() => String, { nullable: true }) importSource!: string | null;
}

@InputType()
export class CreateAccountInput {
  @Field(() => String) name!: string;
  @Field(() => String) type!: string;
  @Field(() => String) currency!: string;
  @Field(() => String, { nullable: true }) importSource?: string | null;
}

@InputType()
export class UpdateAccountInput {
  @Field(() => String, { nullable: true }) name?: string;
  @Field(() => String, { nullable: true }) type?: string;
  @Field(() => String, { nullable: true }) currency?: string;
  @Field(() => String, { nullable: true }) importSource?: string | null;
}

// Tenant from the context only; `id` arguments are matched inside it by the repository.
@Resolver()
@UseGuards(TenantGuard)
export class AccountsResolver {
  constructor(
    @Inject(AccountsService) private readonly service: AccountsService,
  ) {}

  @Query(() => [AccountObject])
  accounts(@Tenant() t: TenantContext) {
    return this.service.list(t);
  }

  @Mutation(() => AccountObject)
  createAccount(
    @Tenant() t: TenantContext,
    @Args('input', { type: () => CreateAccountInput })
    input: CreateAccountInput,
  ) {
    return this.service.create(t, input);
  }

  @Mutation(() => AccountObject)
  updateAccount(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => UpdateAccountInput })
    input: UpdateAccountInput,
  ) {
    return this.service.update(t, id, input);
  }

  @Mutation(() => Boolean)
  deleteAccount(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return this.service.delete(t, id);
  }
}
