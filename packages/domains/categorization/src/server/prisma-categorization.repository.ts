import { clientFor, type PrismaClient } from '@hl/db';
import type { OnModuleDestroy } from '@nestjs/common';
import {
  CategorizationRepository,
  type RuleData,
  type RuleView,
} from './categorization.repository.js';

const select = {
  id: true,
  match: true,
  pattern: true,
  categoryId: true,
  transferAccountId: true,
  priority: true,
} as const;

// Covered by categorization.int.test.ts (real Postgres), not by the unit run.
export class PrismaCategorizationRepository
  extends CategorizationRepository
  implements OnModuleDestroy
{
  constructor(private readonly db: PrismaClient) {
    super();
  }

  onModuleDestroy() {
    return this.db.$disconnect();
  }

  list(householdId: string): Promise<RuleView[]> {
    return this.db.rule.findMany({
      where: { householdId },
      orderBy: [{ priority: 'asc' }, { id: 'asc' }],
      select,
    });
  }

  find(householdId: string, id: string): Promise<RuleView | null> {
    return this.db.rule.findFirst({ where: { id, householdId }, select });
  }

  create(householdId: string, data: RuleData): Promise<RuleView> {
    return this.db.rule.create({ data: { ...data, householdId }, select });
  }

  async update(householdId: string, id: string, patch: Partial<RuleData>) {
    const { count } = await this.db.rule.updateMany({
      where: { id, householdId },
      data: patch,
    });
    return count === 0 ? null : this.find(householdId, id);
  }

  async delete(householdId: string, id: string): Promise<boolean> {
    const { count } = await this.db.rule.deleteMany({
      where: { id, householdId },
    });
    return count > 0;
  }

  async deleteByCategory(
    householdId: string,
    categoryId: string,
  ): Promise<void> {
    await clientFor(this.db).rule.deleteMany({
      where: { householdId, categoryId },
    });
  }
}
