import { MoneyScalar } from '@hl/money/server';
import { Tenant, TenantGuard, type TenantContext } from '@hl/tenancy/server';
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
import { BalancesService } from './balances.service.js';

@ObjectType('BalanceCheck')
export class BalanceCheckObject {
  /** YYYY-MM-DD */
  @Field(() => String) date!: string;
  /** What the bank said. */
  @Field(() => MoneyScalar) balance!: number;
  /** The bank's figure minus ours on that day, as of now. */
  @Field(() => MoneyScalar) difference!: number;
}

@ObjectType('AccountBalance')
export class AccountBalanceObject {
  @Field(() => ID) accountId!: string;
  /** Null without an opening balance. Negative on a card: what is owed. */
  @Field(() => MoneyScalar, { nullable: true }) balance!: number | null;
  @Field(() => BalanceCheckObject, { nullable: true })
  lastCheck!: BalanceCheckObject | null;
}

// Tenant from the context only.
@Resolver()
@UseGuards(TenantGuard)
export class BalancesResolver {
  constructor(
    @Inject(BalancesService) private readonly service: BalancesService,
  ) {}

  /** Every account at the end of `on` (YYYY-MM-DD), transfers included. */
  @Query(() => [AccountBalanceObject])
  accountBalances(
    @Tenant() t: TenantContext,
    @Args('on', { type: () => String }) on: string,
  ) {
    return this.service.list(t, on);
  }

  /** Records the real balance of a day and shows the difference. Changes nothing else. */
  @Mutation(() => BalanceCheckObject)
  checkBalance(
    @Tenant() t: TenantContext,
    @Args('accountId', { type: () => ID }) accountId: string,
    @Args('date', { type: () => String }) date: string,
    @Args('balance', { type: () => MoneyScalar }) balance: number,
  ) {
    return this.service.check(t, { accountId, date, balance });
  }
}
