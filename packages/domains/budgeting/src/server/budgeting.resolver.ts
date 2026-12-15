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
import { BudgetingService } from './budgeting.service.js';

@ObjectType('BudgetLine')
export class BudgetLineObject {
  @Field(() => ID) categoryId!: string;
  /** YYYY-MM */
  @Field(() => String) month!: string;
  @Field(() => MoneyScalar) planned!: number;
  /** Net spent (expense category, refunds reduce it) or earned (income category). */
  @Field(() => MoneyScalar) actual!: number;
  @Field(() => MoneyScalar) remaining!: number;
}

@InputType()
export class SetBudgetInput {
  @Field(() => ID) categoryId!: string;
  /** YYYY-MM */
  @Field(() => String) month!: string;
  @Field(() => MoneyScalar) planned!: number;
}

// Tenant from the context only.
@Resolver()
@UseGuards(TenantGuard)
export class BudgetingResolver {
  constructor(
    @Inject(BudgetingService) private readonly service: BudgetingService,
  ) {}

  @Query(() => [BudgetLineObject])
  budgets(
    @Tenant() t: TenantContext,
    @Args('month', { type: () => String }) month: string,
  ) {
    return this.service.budgets(t, month);
  }

  @Mutation(() => BudgetLineObject)
  setBudget(
    @Tenant() t: TenantContext,
    @Args('input', { type: () => SetBudgetInput }) input: SetBudgetInput,
  ) {
    return this.service.setBudget(t, input);
  }
}
