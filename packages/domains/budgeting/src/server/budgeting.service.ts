import { LedgerService } from '@hl/ledger/server';
import { MoneyScalar } from '@hl/money/server';
import { round2 } from '@hl/money';
import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import { inKindDirection, isMonth, monthRange } from '../shared/index.js';
import { BudgetingRepository } from './budgeting.repository.js';

const fail = (code: string) => new GraphQLError(code, { extensions: { code } });

export const MAX_PLANNED = 999_999_999_999.99; // fits NUMERIC(14,2)

export interface BudgetLine {
  categoryId: string;
  month: string;
  planned: number;
  /** Spent (expense) or earned (income) so far, in the category's own direction; see `inKindDirection`. */
  actual: number;
  /** planned - actual: what is left to spend (negative = over budget). */
  remaining: number;
}

@Injectable()
export class BudgetingService implements OnModuleInit {
  constructor(
    @Inject(BudgetingRepository) private readonly repo: BudgetingRepository,
    @Inject(LedgerService) private readonly ledger: LedgerService,
  ) {}

  onModuleInit() {
    this.ledger.registerCleanup({
      categoryDeleted: (tenant, categoryId) =>
        this.repo.deleteByCategory(tenant.householdId, categoryId),
    });
  }

  /** Upsert: one budget per (household, category, month). */
  async setBudget(
    tenant: TenantContext,
    input: { categoryId: string; month: string; planned: number },
  ): Promise<BudgetLine> {
    if (!isMonth(input.month)) throw fail('INVALID_MONTH');
    try {
      MoneyScalar.parseValue(input.planned); // kernel check: finite, at most 2 decimals
    } catch {
      throw fail('INVALID_BUDGET');
    }
    if (input.planned < 0 || input.planned > MAX_PLANNED)
      throw fail('INVALID_BUDGET');
    const categories = await this.ledger.categories(tenant);
    if (!categories.some((c) => c.id === input.categoryId))
      throw fail('CATEGORY_NOT_FOUND');
    await this.repo.upsert(
      tenant.householdId,
      input.categoryId,
      input.month,
      input.planned,
    );
    return (await this.budgets(tenant, input.month)).find(
      (l) => l.categoryId === input.categoryId,
    )!;
  }

  /** Planned vs. actual for every category that has a budget in `month` (actuals from ledger SQL aggregates). */
  async budgets(tenant: TenantContext, month: string): Promise<BudgetLine[]> {
    if (!isMonth(month)) throw fail('INVALID_MONTH');
    const [budgets, categories, totals] = await Promise.all([
      this.repo.list(tenant.householdId, month),
      this.ledger.categories(tenant),
      this.ledger.aggregateByCategory(tenant, monthRange(month)),
    ]);
    const kind = new Map(categories.map((c) => [c.id, c.kind]));
    const total = new Map(totals.map((t) => [t.categoryId, t.total]));
    return budgets.flatMap((b) => {
      const k = kind.get(b.categoryId);
      if (!k) return []; // orphaned before category deletion cleaned up budgets
      const actual = inKindDirection(k, total.get(b.categoryId) ?? 0);
      return [{ ...b, actual, remaining: round2(b.planned - actual) }];
    });
  }
}
