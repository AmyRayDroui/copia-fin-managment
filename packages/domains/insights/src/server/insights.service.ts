import {
  monthRange,
  inKindDirection,
  isMonth,
  shiftMonth,
  type CategoryKind,
} from '@hl/budgeting';
import { LedgerService } from '@hl/ledger/server';
import { round2, sum } from '@hl/money';
import type { CategoryTotal, MonthCategoryTotal } from '@hl/ledger';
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

export type Totals = Omit<MonthTotals, 'month'>;
export interface YearSummary extends Totals {
  year: number;
  /** January to December, also the ones without any row. */
  months: MonthTotals[];
  /** Per category, with the same category in the part of the previous year up to `previousTo`. */
  byCategory: (CategorySummary & { previous: number })[];
  transfersLeftOut: number;
  /** YYYY-MM-DD: its last day; for a year that is not over yet, the same day a year ago. */
  previousTo: string;
  /** Null when there is nothing to compare with. */
  previous: Totals | null;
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

  async yearSummary(
    tenant: TenantContext,
    year: number,
    today = new Date().toISOString().slice(0, 10),
  ): Promise<YearSummary> {
    if (!Number.isInteger(year) || year < 1900 || year > 9998)
      throw fail('INVALID_YEAR');
    const range = { from: `${year}-01-01`, to: `${year}-12-31` };
    const sameDay = today.slice(5) === '02-29' ? '02-28' : today.slice(5);
    const previousTo = `${year - 1}-${today.startsWith(`${year}-`) ? sameDay : '12-31'}`;
    const [categories, transfersLeftOut, rows, before] = await Promise.all([
      this.ledger.categories(tenant),
      this.ledger.countTransfers(tenant, range),
      this.ledger.aggregateByMonth(tenant, range),
      this.ledger.aggregateByMonth(tenant, {
        from: `${year - 1}-01-01`,
        to: previousTo,
      }),
    ]);
    const kinds = new Map(
      categories.map((c) => [c.id, c.kind as CategoryKind]),
    );
    const current = monthly(year, rows, kinds);
    const previous = monthly(year - 1, before, kinds);
    const was = perCategory(previous);
    const is = perCategory(current);
    return {
      year,
      ...totals(current),
      months: current.map(({ month, income, expense, net }) => ({
        month,
        income,
        expense,
        net,
      })),
      byCategory: [...new Set([...is.keys(), ...was.keys()])]
        .map((key) => {
          const { categoryId, kind } = (is.get(key) ?? was.get(key))!;
          return {
            categoryId,
            kind,
            total: is.get(key)?.total ?? 0,
            count: is.get(key)?.count ?? 0,
            previous: was.get(key)?.total ?? 0,
          };
        })
        .sort((a, b) => b.total - a.total || b.previous - a.previous),
      transfersLeftOut,
      previousTo,
      previous: before.length > 0 ? totals(previous) : null,
    };
  }
}

type Month = ReturnType<typeof summarize>;

function monthly(
  year: number,
  rows: MonthCategoryTotal[],
  kinds: Map<string, CategoryKind>,
): Month[] {
  return Array.from({ length: 12 }, (_, i) => {
    const month = shiftMonth(`${year}-01`, i);
    return summarize(
      month,
      rows.filter((r) => r.month === month),
      kinds,
    );
  });
}

/** The year is the sum of its months, never a query of its own that could disagree with them. */
function totals(months: Month[]): Totals {
  const income = sum(months.map((m) => m.income));
  const expense = sum(months.map((m) => m.expense));
  return { income, expense, net: round2(income - expense) };
}

function perCategory(months: Month[]): Map<string, CategorySummary> {
  const out = new Map<string, CategorySummary>();
  for (const c of months.flatMap((m) => m.byCategory)) {
    const key = `${c.kind}|${c.categoryId}`;
    const so = out.get(key);
    out.set(key, {
      ...c,
      total: sum([so?.total ?? 0, c.total]),
      count: (so?.count ?? 0) + c.count,
    });
  }
  return out;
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
