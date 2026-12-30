import { MoneyScalar } from '@hl/money/server';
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
import { NetWorthService } from './networth.service.js';

@ObjectType('Valuation')
export class ValuationObject {
  /** YYYY-MM-DD */
  @Field(() => String) date!: string;
  /** Never negative, for debts too. */
  @Field(() => MoneyScalar) value!: number;
}

@ObjectType('Holding')
export class HoldingObject {
  @Field(() => ID) id!: string;
  /**
   * property | vehicle | savings | investment | pension | other_asset, or a debt:
   * loan | mortgage | other_debt
   */
  @Field(() => String) kind!: string;
  @Field(() => String) name!: string;
  /** YYYY-MM-DD: sold or paid off, it no longer counts from this day on. */
  @Field(() => String, { nullable: true }) closedOn!: string | null;
  /** Newest first. */
  @Field(() => [ValuationObject]) valuations!: ValuationObject[];
}

@ObjectType('NetWorthPoint')
export class NetWorthPointObject {
  /** YYYY-MM, at its last day */
  @Field(() => String) month!: string;
  @Field(() => MoneyScalar) assets!: number;
  /** Positive. Includes accounts below zero. */
  @Field(() => MoneyScalar) debts!: number;
  @Field(() => MoneyScalar) net!: number;
}

@InputType()
export class HoldingInputObject {
  @Field(() => String) kind!: string;
  @Field(() => String) name!: string;
}

@InputType()
export class ValuationInput {
  /** YYYY-MM-DD */
  @Field(() => String) date!: string;
  @Field(() => MoneyScalar) value!: number;
}

// Tenant from the context only; id arguments are matched inside it.
@Resolver()
@UseGuards(TenantGuard)
export class NetWorthResolver {
  constructor(
    @Inject(NetWorthService) private readonly service: NetWorthService,
  ) {}

  @Query(() => [HoldingObject])
  holdings(@Tenant() t: TenantContext) {
    return this.service.holdings(t);
  }

  /**
   * Accounts (from their opening balance on) and holdings, per month. Informational only.
   * Months before anything is known are left out.
   */
  @Query(() => [NetWorthPointObject])
  netWorth(
    @Tenant() t: TenantContext,
    @Args('fromMonth', { type: () => String }) fromMonth: string,
    @Args('toMonth', { type: () => String }) toMonth: string,
  ) {
    return this.service.history(t, fromMonth, toMonth);
  }

  @Mutation(() => HoldingObject)
  createHolding(
    @Tenant() t: TenantContext,
    @Args('input', { type: () => HoldingInputObject })
    input: HoldingInputObject,
    @Args('first', { type: () => ValuationInput }) first: ValuationInput,
  ) {
    return this.service.create(t, input, first);
  }

  @Mutation(() => HoldingObject)
  updateHolding(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => HoldingInputObject })
    input: HoldingInputObject,
  ) {
    return this.service.update(t, id, input);
  }

  /** A second value for the same day replaces the first. */
  @Mutation(() => HoldingObject)
  recordValuation(
    @Tenant() t: TenantContext,
    @Args('holdingId', { type: () => ID }) id: string,
    @Args('valuation', { type: () => ValuationInput })
    valuation: ValuationInput,
  ) {
    return this.service.recordValuation(t, id, valuation);
  }

  @Mutation(() => HoldingObject)
  deleteValuation(
    @Tenant() t: TenantContext,
    @Args('holdingId', { type: () => ID }) id: string,
    @Args('date', { type: () => String }) date: string,
  ) {
    return this.service.deleteValuation(t, id, date);
  }

  /** Sold or paid off. Without a date: open again. */
  @Mutation(() => HoldingObject)
  closeHolding(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
    @Args('on', { type: () => String, nullable: true }) on?: string | null,
  ) {
    return this.service.close(t, id, on ?? null);
  }

  /** Removes its history too. To keep that, close it. */
  @Mutation(() => Boolean)
  deleteHolding(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return this.service.delete(t, id);
  }
}
