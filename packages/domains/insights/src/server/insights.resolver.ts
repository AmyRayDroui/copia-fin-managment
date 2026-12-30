import { MoneyScalar } from '@hl/money/server';
import { RealtimeService } from '@hl/realtime/server';
import { Tenant, TenantGuard, type TenantContext } from '@hl/tenancy/server';
import { Inject, UseGuards } from '@nestjs/common';
import {
  Args,
  Field,
  ID,
  Int,
  ObjectType,
  Query,
  Resolver,
  Subscription,
} from '@nestjs/graphql';
import { SUMMARY_CHANGED } from '../shared/index.js';
import { InsightsService } from './insights.service.js';

@ObjectType('CategorySummary')
export class CategorySummaryObject {
  /** null = uncategorized */
  @Field(() => ID, { nullable: true }) categoryId!: string | null;
  @Field(() => String) kind!: string;
  /** Net spent (expense, refunds reduce it) or earned (income). */
  @Field(() => MoneyScalar) total!: number;
  @Field(() => Int) count!: number;
}

@ObjectType('MonthTotals')
export class MonthTotalsObject {
  /** YYYY-MM */
  @Field(() => String) month!: string;
  @Field(() => MoneyScalar) income!: number;
  @Field(() => MoneyScalar) expense!: number;
  @Field(() => MoneyScalar) net!: number;
}

@ObjectType('MonthSummary')
export class MonthSummaryObject extends MonthTotalsObject {
  @Field(() => [CategorySummaryObject]) byCategory!: CategorySummaryObject[];
  /** Transfers dated this month: not part of any total here. */
  @Field(() => Int) transfersLeftOut!: number;
  /** The 6 months ending at `month`, oldest first. */
  @Field(() => [MonthTotalsObject]) trend!: MonthTotalsObject[];
}

@ObjectType('SummaryChanged')
export class SummaryChangedObject {
  /** Signal only: refetch `monthSummary` for the month on screen. */
  @Field(() => Boolean) changed!: boolean;
}

export const summaryChangedPayload = () => ({ changed: true });

// Tenant from the context only.
@Resolver()
@UseGuards(TenantGuard)
export class InsightsResolver {
  constructor(
    @Inject(InsightsService) private readonly service: InsightsService,
    @Inject(RealtimeService) private readonly realtime: RealtimeService,
  ) {}

  @Query(() => MonthSummaryObject)
  monthSummary(
    @Tenant() t: TenantContext,
    @Args('month', { type: () => String }) month: string,
  ) {
    return this.service.monthSummary(t, month);
  }

  @Subscription(() => SummaryChangedObject, {
    resolve: () => ({ changed: true }),
  })
  summaryChanged(@Tenant() t: TenantContext) {
    return this.realtime.subscribe(t, SUMMARY_CHANGED);
  }
}
