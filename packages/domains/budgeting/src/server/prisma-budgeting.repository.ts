import { clientFor, type PrismaClient } from '@hl/db';
import { toMoney } from '@hl/ledger/server';
import type { OnModuleDestroy } from '@nestjs/common';
import {
  BudgetingRepository,
  type BudgetView,
} from './budgeting.repository.js';

const select = { categoryId: true, month: true, planned: true } as const;
const toView = (r: {
  categoryId: string;
  month: string;
  planned: { toString(): string };
}): BudgetView => ({ ...r, planned: toMoney(r.planned) });

// Covered by apps/api's budgeting-insights.int.test.ts (real Postgres), not by the unit run.
export class PrismaBudgetingRepository
  extends BudgetingRepository
  implements OnModuleDestroy
{
  constructor(private readonly db: PrismaClient) {
    super();
  }

  onModuleDestroy() {
    return this.db.$disconnect();
  }

  async upsert(
    householdId: string,
    categoryId: string,
    month: string,
    planned: number,
  ): Promise<BudgetView> {
    return toView(
      await this.db.budget.upsert({
        where: {
          householdId_categoryId_month: { householdId, categoryId, month },
        },
        create: { householdId, categoryId, month, planned: planned.toFixed(2) },
        update: { planned: planned.toFixed(2) },
        select,
      }),
    );
  }

  async list(householdId: string, month: string): Promise<BudgetView[]> {
    const rows = await this.db.budget.findMany({
      where: { householdId, month },
      orderBy: { categoryId: 'asc' },
      select,
    });
    return rows.map(toView);
  }

  async deleteByCategory(
    householdId: string,
    categoryId: string,
  ): Promise<void> {
    await clientFor(this.db).budget.deleteMany({
      where: { householdId, categoryId },
    });
  }
}
