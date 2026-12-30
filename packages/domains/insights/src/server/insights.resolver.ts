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

@ObjectType('Totals')
export class TotalsObject {
  @Field(() => MoneyScalar) income!: number;
  @Field(() => MoneyScalar) expense!: number;
  @Field(() => MoneyScalar) net!: number;
}

@ObjectType('YearCategory')
export class YearCategoryObject extends CategorySummaryObject {
  /** The same category in the previous year, up to `previousTo`. */
  @Field(() => MoneyScalar) previous!: number;
}

@ObjectType('YearSummary')
export class YearSummaryObject extends TotalsObject {
  @Field(() => Int) year!: number;
  /** January to December. They add up to the year. */
  @Field(() => [MonthTotalsObject]) months!: MonthTotalsObject[];
  /** Largest first. */
  @Field(() => [YearCategoryObject]) byCategory!: YearCategoryObject[];
  /** Transfers dated this year: not part of any total here. */
  @Field(() => Int) transfersLeftOut!: number;
  /** YYYY-MM-DD: 31 December; for a year that is not over yet, the same day a year ago. */
  @Field(() => String) previousTo!: string;
  /** Null when there is nothing to compare with. */
  @Field(() => TotalsObject, { nullable: true }) previous!: TotalsObject | null;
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

  @Query(() => YearSummaryObject)
  yearSummary(
    @Tenant() t: TenantContext,
    @Args('year', { type: () => Int }) year: number,
  ) {
    return this.service.yearSummary(t, year);
  }

  @Subscription(() => SummaryChangedObject, {
    resolve: () => ({ changed: true }),
  })
  summaryChanged(@Tenant() t: TenantContext) {
    return this.realtime.subscribe(t, SUMMARY_CHANGED);
  }
}
