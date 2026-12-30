import {
  monthRange,
  inKindDirection,
  isMonth,
  shiftMonth,
  type CategoryKind,
} from '@hl/budgeting';
import { LedgerService } from '@hl/ledger/server';
import { round2, sum } from '@hl/money';
import type { CategoryTotal } from '@hl/ledger';
import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable } from '@nestjs/common';
import { GraphQLError } from 'graphql';

const fail = (code: string) => new GraphQLError(code, { extensions: { code } });

export const TREND_MONTHS = 6;

export interface CategorySummary {
  categoryId: string | null;
  kind: CategoryKind;
  /** In the category's own direction (see `inKindDirection`): net spend for expense, net earned for income. */
  total: number;
  count: number;
}
export interface MonthTotals {
  month: string;
  income: number;
  expense: number;
  net: number;
}
export interface MonthSummary extends MonthTotals {
  byCategory: CategorySummary[];
  /** Transfers dated this month: not part of any total here. */
  transfersLeftOut: number;
  /** The last 6 months ending at `month`, oldest first. */
  trend: MonthTotals[];
}

@Injectable()
export class InsightsService {
  constructor(@Inject(LedgerService) private readonly ledger: LedgerService) {}

  async monthSummary(
    tenant: TenantContext,
    month: string,
  ): Promise<MonthSummary> {
    if (!isMonth(month)) throw fail('INVALID_MONTH');
    const months = Array.from({ length: TREND_MONTHS }, (_, i) =>
      shiftMonth(month, i + 1 - TREND_MONTHS),
    );
    const [categories, transfersLeftOut, ...perMonth] = await Promise.all([
      this.ledger.categories(tenant),
      this.ledger.countTransfers(tenant, monthRange(month)),
      ...months.map((m) =>
        this.ledger.aggregateByCategory(tenant, monthRange(m)),
      ),
    ]);
    const kinds = new Map(
      categories.map((c) => [c.id, c.kind as CategoryKind]),
    );
    const summaries = perMonth.map((totals, i) =>
      summarize(months[i]!, totals, kinds),
    );
    const { byCategory, ...current } = summaries.at(-1)!;
    return {
      ...current,
      byCategory,
      transfersLeftOut,
      trend: summaries.map(({ month: m, income, expense, net }) => ({
        month: m,
        income,
        expense,
        net,
      })),
    };
  }
}

/**
 * Income = net of income-kind categories, expense = net of expense-kind categories (refunds
 * reduce it), so `net = income - expense` equals the plain SQL SUM of every amount in the month.
 * Uncategorized rows (or ones whose category vanished) take their kind from the sign of their total.
 */
function summarize(
  month: string,
  totals: CategoryTotal[],
  kinds: Map<string, CategoryKind>,
): MonthTotals & { byCategory: CategorySummary[] } {
  const byCategory = totals.map((t) => {
    const kind =
      (t.categoryId && kinds.get(t.categoryId)) ||
      (t.total >= 0 ? 'income' : 'expense');
    return {
      categoryId: t.categoryId,
      kind,
      total: inKindDirection(kind, t.total),
      count: t.count,
    };
  });
  const of = (kind: CategoryKind) =>
    sum(byCategory.filter((c) => c.kind === kind).map((c) => c.total));
  const income = of('income');
  const expense = of('expense');
  return { month, income, expense, net: round2(income - expense), byCategory };
}
