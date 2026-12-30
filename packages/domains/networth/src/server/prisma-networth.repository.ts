import { clientFor, type PrismaClient } from '@hl/db';
import { toMoney } from '@hl/money/server';
import type { OnModuleDestroy } from '@nestjs/common';
import {
  NetWorthRepository,
  type HoldingData,
  type HoldingView,
  type ValuationView,
} from './networth.repository.js';

const day = (d: Date) => d.toISOString().slice(0, 10);

// Covered by apps/api's networth-goals.int.test.ts (real Postgres), not by the unit run.
export class PrismaNetWorthRepository
  extends NetWorthRepository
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

  async list(householdId: string): Promise<HoldingView[]> {
    const rows = await this.client.holding.findMany({
      where: { householdId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        kind: true,
        name: true,
        closedOn: true,
        valuations: {
          orderBy: { date: 'desc' },
          select: { date: true, value: true },
        },
      },
    });
    return rows.map((r) => ({
      ...r,
      closedOn: r.closedOn && day(r.closedOn),
      valuations: r.valuations.map((v) => ({
        date: day(v.date),
        value: toMoney(v.value),
      })),
    }));
  }

  async create(
    householdId: string,
    data: HoldingData,
    first: ValuationView,
  ): Promise<string> {
    const { id } = await this.client.holding.create({
      data: {
        ...data,
        householdId,
        valuations: {
          create: {
            householdId,
            date: new Date(first.date),
            value: first.value.toFixed(2),
          },
        },
      },
      select: { id: true },
    });
    return id;
  }

  async update(
    householdId: string,
    id: string,
    { closedOn, ...data }: Partial<HoldingData> & { closedOn?: string | null },
  ): Promise<boolean> {
    const { count } = await this.client.holding.updateMany({
      where: { id, householdId },
      data: {
        ...data,
        ...(closedOn !== undefined && {
          closedOn: closedOn && new Date(closedOn),
        }),
      },
    });
    return count > 0;
  }

  async delete(householdId: string, id: string): Promise<boolean> {
    const { count } = await this.client.holding.deleteMany({
      where: { id, householdId },
    });
    return count > 0;
  }

  async saveValuation(
    householdId: string,
    holdingId: string,
    v: ValuationView,
  ): Promise<void> {
    const date = new Date(v.date);
    const value = v.value.toFixed(2);
    await this.client.valuation.upsert({
      where: { holdingId_date: { holdingId, date } },
      create: { householdId, holdingId, date, value },
      update: { value },
    });
  }

  async deleteValuation(
    householdId: string,
    holdingId: string,
    date: string,
  ): Promise<boolean> {
    const { count } = await this.client.valuation.deleteMany({
      where: { householdId, holdingId, date: new Date(date) },
    });
    return count > 0;
  }
}
