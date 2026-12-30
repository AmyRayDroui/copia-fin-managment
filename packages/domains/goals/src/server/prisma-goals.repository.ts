import { clientFor, type PrismaClient } from '@hl/db';
import { toMoney } from '@hl/money/server';
import type { OnModuleDestroy } from '@nestjs/common';
import {
  GoalsRepository,
  type ContributionView,
  type GoalData,
  type GoalView,
} from './goals.repository.js';

const day = (d: Date) => d.toISOString().slice(0, 10);
const toRow = (d: GoalData) => ({
  ...d,
  target: d.target.toFixed(2),
  targetDate: d.targetDate && new Date(d.targetDate),
});

// Covered by apps/api's networth-goals.int.test.ts (real Postgres), not by the unit run.
export class PrismaGoalsRepository
  extends GoalsRepository
  implements OnModuleDestroy
{
  constructor(private readonly db: PrismaClient) {
    super();
  }

  private get client() {
    return clientFor(this.db);
  }

  onModuleDestroy() {
    return this.db.$disconnect();
  }

  async list(householdId: string): Promise<GoalView[]> {
    const rows = await this.client.goal.findMany({
      where: { householdId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        name: true,
        target: true,
        targetDate: true,
        linkedAccountId: true,
        linkedHoldingId: true,
        contributions: {
          orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
          select: { id: true, date: true, amount: true },
        },
      },
    });
    return rows.map((r) => ({
      ...r,
      target: toMoney(r.target),
      targetDate: r.targetDate && day(r.targetDate),
      contributions: r.contributions.map((c) => ({
        id: c.id,
        date: day(c.date),
        amount: toMoney(c.amount),
      })),
    }));
  }

  async create(householdId: string, data: GoalData): Promise<string> {
    const { id } = await this.client.goal.create({
      data: { ...toRow(data), householdId },
      select: { id: true },
    });
    return id;
  }

  async update(
    householdId: string,
    id: string,
    data: GoalData,
  ): Promise<boolean> {
    const { count } = await this.client.goal.updateMany({
      where: { id, householdId },
      data: toRow(data),
    });
    return count > 0;
  }

  async delete(householdId: string, id: string): Promise<boolean> {
    const { count } = await this.client.goal.deleteMany({
      where: { id, householdId },
    });
    return count > 0;
  }

  async addContribution(
    householdId: string,
    goalId: string,
    c: Omit<ContributionView, 'id'>,
  ): Promise<void> {
    await this.client.goalContribution.create({
      data: {
        householdId,
        goalId,
        date: new Date(c.date),
        amount: c.amount.toFixed(2),
      },
    });
  }

  async deleteContribution(
    householdId: string,
    id: string,
  ): Promise<string | null> {
    const where = { id, householdId };
    const row = await this.client.goalContribution.findFirst({
      where,
      select: { goalId: true },
    });
    const { count } = await this.client.goalContribution.deleteMany({ where });
    return row && count > 0 ? row.goalId : null;
  }
}
