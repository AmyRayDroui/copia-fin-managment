import type { PrismaClient } from '@hl/db';
import type { OnModuleDestroy } from '@nestjs/common';
import type { TransactionView } from './ledger.repository.js';
import { toMoney } from './money.js';
import { toView } from './prisma-ledger.repository.js';
import { SuggestionsRepository } from './suggestions.repository.js';
import {
  PAIR_WINDOW_DAYS,
  type CardDay,
  type CardFile,
  type Debit,
  type Pair,
} from './suggestions.js';

const MAX_PAIRS = 1000;
const MAX_DEBITS = 1000;

type Decimal = { toString(): string };
const day = (d: Date) => d.toISOString().slice(0, 10);

// Covered by ledger.int.test.ts (real Postgres), not by the unit run.
export class PrismaSuggestionsRepository
  extends SuggestionsRepository
  implements OnModuleDestroy
{
  constructor(private readonly db: PrismaClient) {
    super();
  }

  onModuleDestroy() {
    return this.db.$disconnect();
  }

  pairs(householdId: string): Promise<Pair[]> {
    return this.db.$queryRaw<Pair[]>`
      SELECT a."id" AS "out", b."id" AS "into"
      FROM "Transaction" a
      JOIN "Transaction" b
        ON b."householdId" = a."householdId"
        AND b."amount" = -a."amount"
        AND b."currency" = a."currency"
        AND b."accountId" <> a."accountId"
        AND b."date" BETWEEN a."date" - ${PAIR_WINDOW_DAYS}::int AND a."date" + ${PAIR_WINDOW_DAYS}::int
      WHERE a."householdId" = ${householdId} AND a."amount" < 0
        AND a."transferPairId" IS NULL AND b."transferPairId" IS NULL
        AND a."origin" <> 'draft' AND b."origin" <> 'draft'
        AND (a."kind" = 'regular' OR b."kind" = 'regular')
        -- a side already marked as going to some account only fits that account
        AND COALESCE(a."counterpartAccountId", b."accountId") = b."accountId"
        AND COALESCE(b."counterpartAccountId", a."accountId") = a."accountId"
      ORDER BY ABS(a."date" - b."date"), a."date" DESC, a."id", b."id"
      LIMIT ${MAX_PAIRS}`;
  }

  async debits(householdId: string): Promise<Debit[]> {
    const rows = await this.db.transaction.findMany({
      where: {
        householdId,
        kind: 'regular',
        origin: { not: 'draft' },
        amount: { lt: 0 },
        account: { type: { not: 'card' } },
      },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      select: { id: true, accountId: true, date: true, amount: true },
      take: MAX_DEBITS,
    });
    return rows.map((r) => ({
      ...r,
      date: day(r.date),
      amount: toMoney(r.amount),
    }));
  }

  async cardDays(householdId: string): Promise<CardDay[]> {
    const rows = await this.db.$queryRaw<
      { accountId: string; date: Date; total: Decimal; count: number }[]
    >`
      SELECT t."accountId", t."date", SUM(t."amount") AS total, COUNT(*)::int AS count
      FROM "Transaction" t JOIN "Account" a ON a."id" = t."accountId"
      WHERE t."householdId" = ${householdId} AND t."kind" = 'regular' AND a."type" = 'card'
        AND t."origin" <> 'draft'
      GROUP BY t."accountId", t."date"`;
    return rows.map((r) => ({
      ...r,
      date: day(r.date),
      total: toMoney(r.total),
    }));
  }

  async cardFiles(householdId: string): Promise<CardFile[]> {
    const rows = await this.db.$queryRaw<
      {
        accountId: string;
        importJobId: string;
        from: Date;
        to: Date;
        total: Decimal;
        count: number;
      }[]
    >`
      SELECT t."accountId", t."importJobId", MIN(t."date") AS "from", MAX(t."date") AS "to",
             SUM(t."amount") AS total, COUNT(*)::int AS count
      FROM "Transaction" t JOIN "Account" a ON a."id" = t."accountId"
      WHERE t."householdId" = ${householdId} AND t."kind" = 'regular' AND a."type" = 'card'
        AND t."importJobId" IS NOT NULL
      GROUP BY t."accountId", t."importJobId"`;
    return rows.map((r) => ({
      ...r,
      from: day(r.from),
      to: day(r.to),
      total: toMoney(r.total),
    }));
  }

  async transactions(
    householdId: string,
    ids: string[],
  ): Promise<TransactionView[]> {
    const rows = await this.db.transaction.findMany({
      where: { householdId, id: { in: ids } },
    });
    return rows.map(toView);
  }

  async dismissed(householdId: string): Promise<string[]> {
    const rows = await this.db.dismissedSuggestion.findMany({
      where: { householdId },
      select: { key: true },
    });
    return rows.map((r) => r.key);
  }

  async dismiss(householdId: string, key: string): Promise<void> {
    await this.db.dismissedSuggestion.createMany({
      data: [{ householdId, key }],
      skipDuplicates: true,
    });
  }
}
