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
import { GoalsService } from './goals.service.js';

@ObjectType('GoalContribution')
export class GoalContributionObject {
  @Field(() => ID) id!: string;
  /** YYYY-MM-DD */
  @Field(() => String) date!: string;
  /** Negative = taken out. */
  @Field(() => MoneyScalar) amount!: number;
}

@ObjectType('Goal')
export class GoalObject {
  @Field(() => ID) id!: string;
  @Field(() => String) name!: string;
  @Field(() => MoneyScalar) target!: number;
  /** YYYY-MM-DD */
  @Field(() => String, { nullable: true }) targetDate!: string | null;
  /** Follows this account's balance, */
  @Field(() => ID, { nullable: true }) linkedAccountId!: string | null;
  /** or this holding's value; else its contributions. */
  @Field(() => ID, { nullable: true }) linkedHoldingId!: string | null;
  /** Null while what it follows has no known value. */
  @Field(() => MoneyScalar, { nullable: true }) saved!: number | null;
  /** Zero once met; null without a target date. */
  @Field(() => MoneyScalar, { nullable: true }) neededPerMonth!: number | null;
  /** Newest first. */
  @Field(() => [GoalContributionObject])
  contributions!: GoalContributionObject[];
}

@InputType()
export class GoalInputObject {
  @Field(() => String) name!: string;
  @Field(() => MoneyScalar) target!: number;
  @Field(() => String, { nullable: true }) targetDate?: string | null;
  /** One of the two at most. */
  @Field(() => ID, { nullable: true }) linkedAccountId?: string | null;
  @Field(() => ID, { nullable: true }) linkedHoldingId?: string | null;
}

// Tenant from the context only; id arguments are matched inside it.
@Resolver()
@UseGuards(TenantGuard)
export class GoalsResolver {
  constructor(@Inject(GoalsService) private readonly service: GoalsService) {}

  @Query(() => [GoalObject])
  goals(@Tenant() t: TenantContext) {
    return this.service.list(t);
  }

  @Mutation(() => GoalObject)
  createGoal(
    @Tenant() t: TenantContext,
    @Args('input', { type: () => GoalInputObject }) input: GoalInputObject,
  ) {
    return this.service.create(t, input);
  }

  /** Replaces every field. */
  @Mutation(() => GoalObject)
  updateGoal(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => GoalInputObject }) input: GoalInputObject,
  ) {
    return this.service.update(t, id, input);
  }

  @Mutation(() => Boolean)
  deleteGoal(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return this.service.delete(t, id);
  }

  @Mutation(() => GoalObject)
  addContribution(
    @Tenant() t: TenantContext,
    @Args('goalId', { type: () => ID }) goalId: string,
    @Args('date', { type: () => String }) date: string,
    @Args('amount', { type: () => MoneyScalar }) amount: number,
  ) {
    return this.service.addContribution(t, goalId, date, amount);
  }

  @Mutation(() => GoalObject)
  deleteContribution(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return this.service.deleteContribution(t, id);
  }
}
