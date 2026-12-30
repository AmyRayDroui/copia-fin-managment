import type { PrismaClient } from '@hl/db';
import type { OnModuleDestroy } from '@nestjs/common';
import {
  BalancesRepository,
  type AccountBalanceOn,
  type RecordedCheck,
} from './balances.repository.js';
import { toMoney } from './money.js';

type Decimal = { toString(): string };

// Covered by ledger.int.test.ts (real Postgres), not by the unit run.
export class PrismaBalancesRepository
  extends BalancesRepository
  implements OnModuleDestroy
{
  constructor(private readonly db: PrismaClient) {
    super();
  }

  onModuleDestroy() {
    return this.db.$disconnect();
  }

  async on(householdId: string, days: string[]): Promise<AccountBalanceOn[]> {
    const rows = await this.db.$queryRaw<
      { accountId: string; day: string; balance: Decimal }[]
    >`
      WITH moves AS (
        SELECT "accountId", "date", "amount"
        FROM "Transaction"
        WHERE "householdId" = ${householdId} AND "origin" <> 'draft'
        UNION ALL
        SELECT "counterpartAccountId", "date", -"amount"
        FROM "Transaction"
        WHERE "householdId" = ${householdId} AND "kind" = 'transfer'
          AND "counterpartAccountId" IS NOT NULL AND "transferPairId" IS NULL
      )
      SELECT a."id" AS "accountId", d.day::text AS day,
             a."openingBalance" + COALESCE(SUM(m."amount"), 0) AS balance
      FROM "Account" a
      CROSS JOIN unnest(${days}::date[]) AS d(day)
      LEFT JOIN moves m
        ON m."accountId" = a."id" AND m."date" > a."openingDate" AND m."date" <= d.day
      WHERE a."householdId" = ${householdId} AND a."openingDate" <= d.day
      GROUP BY a."id", d.day`;
    return rows.map((r) => ({ ...r, balance: toMoney(r.balance) }));
  }

  async latestChecks(householdId: string): Promise<RecordedCheck[]> {
    const rows = await this.db.balanceCheck.findMany({
      where: { householdId },
      distinct: ['accountId'],
      orderBy: [{ accountId: 'asc' }, { date: 'desc' }],
      select: { accountId: true, date: true, balance: true },
    });
    return rows.map((r) => ({
      ...r,
      date: r.date.toISOString().slice(0, 10),
      balance: toMoney(r.balance),
    }));
  }

  async saveCheck(householdId: string, c: RecordedCheck): Promise<void> {
    const date = new Date(c.date);
    const balance = c.balance.toFixed(2);
    await this.db.balanceCheck.upsert({
      where: { accountId_date: { accountId: c.accountId, date } },
      create: { householdId, accountId: c.accountId, date, balance },
      update: { balance },
    });
  }
}
