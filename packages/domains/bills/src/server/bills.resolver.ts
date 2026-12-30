import { TransactionObject } from '@hl/ledger/server';
import { MoneyScalar } from '@hl/money/server';
import { RealtimeService } from '@hl/realtime/server';
import { Tenant, TenantGuard, type TenantContext } from '@hl/tenancy/server';
import { Inject, UseGuards } from '@nestjs/common';
import {
  Args,
  Field,
  ID,
  InputType,
  Int,
  Mutation,
  ObjectType,
  Query,
  Resolver,
  Subscription,
} from '@nestjs/graphql';
import { BILLS_CHANGED } from '../shared/index.js';
import { BillsService } from './bills.service.js';

@ObjectType('Bill')
export class BillObject {
  @Field(() => ID) id!: string;
  @Field(() => String) name!: string;
  /** Null: it may be paid from any account. */
  @Field(() => ID, { nullable: true }) accountId!: string | null;
  @Field(() => ID, { nullable: true }) categoryId!: string | null;
  /** Positive. */
  @Field(() => MoneyScalar) expectedAmount!: number;
  /** The amount changes: a payment may be 20% off. */
  @Field(() => Boolean) isEstimate!: boolean;
  /** 1 = monthly, 12 = yearly. */
  @Field(() => Int) everyMonths!: number;
  /** A shorter month uses its last day. */
  @Field(() => Int) dayOfMonth!: number;
  /** YYYY-MM-DD, the first due date */
  @Field(() => String) startsOn!: string;
  @Field(() => String, { nullable: true }) endsOn!: string | null;
  /** Text to look for in the payment's description. */
  @Field(() => String, { nullable: true }) matchPattern!: string | null;
}

@ObjectType('BillOccurrence')
export class BillOccurrenceObject {
  @Field(() => ID) id!: string;
  @Field(() => BillObject) bill!: BillObject;
  /** YYYY-MM-DD */
  @Field(() => String) dueDate!: string;
  /** due | paid | skipped */
  @Field(() => String) status!: string;
  /** The payment; null on a paid one that was marked by hand. */
  @Field(() => ID, { nullable: true }) transactionId!: string | null;
}

/** A regular charge that is not a bill yet: the values for `createBill`. */
@ObjectType('BillSuggestion')
export class BillSuggestionObject {
  @Field(() => ID) id!: string;
  @Field(() => String) name!: string;
  @Field(() => ID) accountId!: string;
  @Field(() => ID, { nullable: true }) categoryId!: string | null;
  @Field(() => MoneyScalar) expectedAmount!: number;
  @Field(() => Boolean) isEstimate!: boolean;
  @Field(() => Int) everyMonths!: number;
  @Field(() => Int) dayOfMonth!: number;
  @Field(() => String) startsOn!: string;
  @Field(() => String) matchPattern!: string;
  /** How many charges it was seen in. */
  @Field(() => Int) count!: number;
}

@InputType()
export class BillInputObject {
  @Field(() => String) name!: string;
  @Field(() => ID, { nullable: true }) accountId?: string | null;
  @Field(() => ID, { nullable: true }) categoryId?: string | null;
  @Field(() => MoneyScalar) expectedAmount!: number;
  @Field(() => Boolean, { nullable: true }) isEstimate?: boolean | null;
  /** Default 1. */
  @Field(() => Int, { nullable: true }) everyMonths?: number | null;
  /** YYYY-MM-DD, the first due date */
  @Field(() => String) startsOn!: string;
  /** Default: the day of `startsOn`. Say 31 for "the last day" when that month is shorter. */
  @Field(() => Int, { nullable: true }) dayOfMonth?: number | null;
  @Field(() => String, { nullable: true }) endsOn?: string | null;
  @Field(() => String, { nullable: true }) matchPattern?: string | null;
}

// Tenant from the context only; id arguments are matched inside it by the repository.
@Resolver()
@UseGuards(TenantGuard)
export class BillsResolver {
  constructor(@Inject(BillsService) private readonly service: BillsService) {}

  @Query(() => [BillObject])
  bills(@Tenant() t: TenantContext) {
    return this.service.list(t);
  }

  /** Oldest first. Bills are planned 60 days ahead. */
  @Query(() => [BillOccurrenceObject])
  billOccurrences(
    @Tenant() t: TenantContext,
    @Args('from', { type: () => String }) from: string,
    @Args('to', { type: () => String }) to: string,
  ) {
    return this.service.occurrences(t, from, to);
  }

  /** Transactions that could be the payment, closest amount first. */
  @Query(() => [TransactionObject])
  billCandidates(
    @Tenant() t: TenantContext,
    @Args('occurrenceId', { type: () => ID }) id: string,
  ) {
    return this.service.candidates(t, id);
  }

  @Query(() => [BillSuggestionObject])
  billSuggestions(@Tenant() t: TenantContext) {
    return this.service.suggestions(t);
  }

  @Mutation(() => BillObject)
  createBill(
    @Tenant() t: TenantContext,
    @Args('input', { type: () => BillInputObject }) input: BillInputObject,
  ) {
    return this.service.create(t, input);
  }

  /** Replaces every field. What was paid or skipped stays. */
  @Mutation(() => BillObject)
  updateBill(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => BillInputObject }) input: BillInputObject,
  ) {
    return this.service.update(t, id, input);
  }

  @Mutation(() => Boolean)
  deleteBill(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return this.service.delete(t, id);
  }

  /** Marks it paid, by this transaction or (without one) some other way. */
  @Mutation(() => BillOccurrenceObject)
  matchBill(
    @Tenant() t: TenantContext,
    @Args('occurrenceId', { type: () => ID }) id: string,
    @Args('transactionId', { type: () => ID, nullable: true })
    transactionId?: string | null,
  ) {
    return this.service.match(t, id, transactionId ?? null);
  }

  @Mutation(() => BillOccurrenceObject)
  skipBill(
    @Tenant() t: TenantContext,
    @Args('occurrenceId', { type: () => ID }) id: string,
  ) {
    return this.service.skip(t, id);
  }

  /** Due again: undoes a match, "paid" or "skipped". */
  @Mutation(() => BillOccurrenceObject)
  reopenBill(
    @Tenant() t: TenantContext,
    @Args('occurrenceId', { type: () => ID }) id: string,
  ) {
    return this.service.reopen(t, id);
  }

  @Mutation(() => Boolean)
  dismissBillSuggestion(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return this.service.dismissSuggestion(t, id);
  }
}

/** API-only, like ledger's. A signal: clients refetch their bills. */
@Resolver()
@UseGuards(TenantGuard)
export class BillsSubscriptionsResolver {
  constructor(
    @Inject(RealtimeService) private readonly realtime: RealtimeService,
  ) {}

  @Subscription(() => Boolean, { resolve: () => true })
  billsChanged(@Tenant() t: TenantContext) {
    return this.realtime.subscribe(t, BILLS_CHANGED);
  }
}
