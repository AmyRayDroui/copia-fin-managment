import { clientFor, inTransaction, type PrismaClient } from '@hl/db';
import { toMoney } from '@hl/ledger/server';
import type { OnModuleDestroy } from '@nestjs/common';
import {
  BillsRepository,
  type BillData,
  type BillView,
  type MatchResult,
  type OccurrenceView,
} from './bills.repository.js';

const day = (d: Date) => d.toISOString().slice(0, 10);
const date = (s: string) => new Date(s);

const billFields = {
  id: true,
  name: true,
  accountId: true,
  categoryId: true,
  expectedAmount: true,
  isEstimate: true,
  everyMonths: true,
  dayOfMonth: true,
  startsOn: true,
  endsOn: true,
  matchPattern: true,
} as const;
const occurrenceFields = {
  id: true,
  dueDate: true,
  transactionId: true,
  closedAs: true,
  rejected: true,
  bill: { select: billFields },
} as const;

type BillRow = Omit<BillView, 'expectedAmount' | 'startsOn' | 'endsOn'> & {
  expectedAmount: { toString(): string };
  startsOn: Date;
  endsOn: Date | null;
};
const toBill = (r: BillRow): BillView => ({
  ...r,
  expectedAmount: toMoney(r.expectedAmount),
  startsOn: day(r.startsOn),
  endsOn: r.endsOn && day(r.endsOn),
});
const toOccurrence = ({
  closedAs,
  ...r
}: {
  id: string;
  dueDate: Date;
  transactionId: string | null;
  closedAs: 'paid' | 'skipped' | null;
  rejected: string[];
  bill: BillRow;
}): OccurrenceView => ({
  ...r,
  dueDate: day(r.dueDate),
  status: r.transactionId ? 'paid' : (closedAs ?? 'due'),
  bill: toBill(r.bill),
});
const toRow = (d: BillData) => ({
  ...d,
  expectedAmount: d.expectedAmount.toFixed(2),
  startsOn: date(d.startsOn),
  endsOn: d.endsOn && date(d.endsOn),
});
const errorCode = (e: unknown) => (e as { code?: unknown } | null)?.code;

// Covered by bills.int.test.ts (real Postgres), not by the unit run.
export class PrismaBillsRepository
  extends BillsRepository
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

  transaction<T>(fn: () => Promise<T>): Promise<T> {
    return inTransaction(this.db, fn);
  }

  page(
    after: string | null,
    take: number,
  ): Promise<{ id: string; householdId: string }[]> {
    return this.client.bill.findMany({
      where: after ? { id: { gt: after } } : {},
      orderBy: { id: 'asc' },
      select: { id: true, householdId: true },
      take,
    });
  }

  async list(householdId: string): Promise<BillView[]> {
    const rows = await this.client.bill.findMany({
      where: { householdId },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: billFields,
    });
    return rows.map(toBill);
  }

  async lock(householdId: string, id: string): Promise<BillView | null> {
    await this.client.$queryRaw`
      SELECT 1 FROM "Bill" WHERE "id" = ${id} AND "householdId" = ${householdId} FOR UPDATE`;
    const row = await this.client.bill.findFirst({
      where: { id, householdId },
      select: billFields,
    });
    return row && toBill(row);
  }

  async create(householdId: string, data: BillData): Promise<BillView> {
    return toBill(
      await this.client.bill.create({
        data: { ...toRow(data), householdId },
        select: billFields,
      }),
    );
  }

  async update(
    householdId: string,
    id: string,
    data: BillData,
  ): Promise<BillView> {
    return toBill(
      await this.client.bill.update({
        where: { id, householdId },
        data: toRow(data),
        select: billFields,
      }),
    );
  }

  async delete(householdId: string, id: string): Promise<boolean> {
    const { count } = await this.client.bill.deleteMany({
      where: { id, householdId },
    });
    return count > 0;
  }

  async occurrences(
    householdId: string,
    range: { from: string; to: string; onlyDue?: boolean },
  ): Promise<OccurrenceView[]> {
    const rows = await this.client.billOccurrence.findMany({
      where: {
        householdId,
        dueDate: { gte: date(range.from), lte: date(range.to) },
        ...(range.onlyDue && { transactionId: null, closedAs: null }),
      },
      orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
      select: occurrenceFields,
    });
    return rows.map(toOccurrence);
  }

  async findOccurrence(
    householdId: string,
    id: string,
  ): Promise<OccurrenceView | null> {
    const row = await this.client.billOccurrence.findFirst({
      where: { id, householdId },
      select: occurrenceFields,
    });
    return row && toOccurrence(row);
  }

  async dueDatesOf(householdId: string, billId: string): Promise<string[]> {
    const rows = await this.client.billOccurrence.findMany({
      where: { householdId, billId },
      select: { dueDate: true },
    });
    return rows.map((r) => day(r.dueDate));
  }

  async addOccurrences(
    householdId: string,
    billId: string,
    dueDates: string[],
  ): Promise<number> {
    const { count } = await this.client.billOccurrence.createMany({
      data: dueDates.map((d) => ({ householdId, billId, dueDate: date(d) })),
      skipDuplicates: true,
    });
    return count;
  }

  async deleteDue(householdId: string, billId: string): Promise<void> {
    await this.client.billOccurrence.deleteMany({
      where: { householdId, billId, transactionId: null, closedAs: null },
    });
  }

  async match(
    householdId: string,
    id: string,
    transactionId: string,
    { onlyDue = false } = {},
  ): Promise<MatchResult> {
    try {
      const { count } = await this.client.billOccurrence.updateMany({
        where: {
          id,
          householdId,
          ...(onlyDue && { transactionId: null, closedAs: null }),
        },
        data: { transactionId, closedAs: null },
      });
      return count > 0 ? 'matched' : 'gone';
    } catch (e) {
      if (errorCode(e) === 'P2002') return 'taken'; // it pays another bill
      if (errorCode(e) === 'P2003') return 'gone'; // the transaction was just deleted
      throw e;
    }
  }

  async close(householdId: string, id: string, as: 'paid' | 'skipped') {
    await this.client.billOccurrence.updateMany({
      where: { id, householdId },
      data: { transactionId: null, closedAs: as },
    });
  }

  async reopen(householdId: string, id: string, reject: string | null) {
    await this.client.billOccurrence.updateMany({
      where: { id, householdId },
      data: {
        transactionId: null,
        closedAs: null,
        ...(reject && { rejected: { push: reject } }),
      },
    });
  }

  async matchedAmong(
    householdId: string,
    transactionIds: string[],
  ): Promise<string[]> {
    const rows = await this.client.$queryRaw<{ id: string }[]>`
      SELECT "transactionId" AS id FROM "BillOccurrence"
      WHERE "householdId" = ${householdId} AND "transactionId" = ANY(${transactionIds})`;
    return rows.map((r) => r.id);
  }

  async dismissed(householdId: string): Promise<string[]> {
    const rows = await this.client.dismissedBillSuggestion.findMany({
      where: { householdId },
      select: { key: true },
    });
    return rows.map((r) => r.key);
  }

  async dismiss(householdId: string, key: string): Promise<void> {
    await this.client.dismissedBillSuggestion.createMany({
      data: [{ householdId, key }],
      skipDuplicates: true,
    });
  }
}
