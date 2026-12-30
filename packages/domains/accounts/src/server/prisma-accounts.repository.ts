import type { PrismaClient } from '@hl/db';
import { toMoney } from '@hl/money/server';
import type { OnModuleDestroy } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import {
  AccountsRepository,
  type AccountData,
  type AccountView,
  type OpeningBalance,
} from './accounts.repository.js';

const select = {
  id: true,
  name: true,
  type: true,
  currency: true,
  importSource: true,
  openingBalance: true,
  openingDate: true,
} as const;

type Row = Omit<AccountView, 'openingBalance' | 'openingDate'> & {
  openingBalance: { toString(): string } | null;
  openingDate: Date | null;
};
const toView = (r: Row): AccountView => ({
  ...r,
  openingBalance: r.openingBalance && toMoney(r.openingBalance),
  openingDate: r.openingDate && r.openingDate.toISOString().slice(0, 10),
});

// Covered by accounts.int.test.ts (real Postgres), not by the unit run.
export class PrismaAccountsRepository
  extends AccountsRepository
  implements OnModuleDestroy
{
  constructor(private readonly db: PrismaClient) {
    super();
  }

  onModuleDestroy() {
    return this.db.$disconnect();
  }

  async list(householdId: string): Promise<AccountView[]> {
    const rows = await this.db.account.findMany({
      where: { householdId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select,
    });
    return rows.map(toView);
  }

  async create(householdId: string, data: AccountData): Promise<AccountView> {
    return toView(
      await this.db.account.create({ data: { ...data, householdId }, select }),
    );
  }

  setOpening(householdId: string, id: string, opening: OpeningBalance | null) {
    return this.patch(householdId, id, {
      openingBalance: opening && opening.balance.toFixed(2),
      openingDate: opening && new Date(opening.date),
    });
  }

  update(householdId: string, id: string, data: Partial<AccountData>) {
    return this.patch(householdId, id, data);
  }

  private async patch(
    householdId: string,
    id: string,
    data: Partial<AccountData> & {
      openingBalance?: string | null;
      openingDate?: Date | null;
    },
  ): Promise<AccountView | null> {
    const { count } = await this.db.account.updateMany({
      where: { id, householdId },
      data,
    });
    if (count === 0) return null;
    const row = await this.db.account.findFirst({
      where: { id, householdId },
      select,
    });
    return row && toView(row);
  }

  async delete(householdId: string, id: string): Promise<boolean> {
    try {
      const { count } = await this.db.account.deleteMany({
        where: { id, householdId },
      });
      return count > 0;
    } catch (e) {
      // P2003: foreign key violation (ledger transactions still reference the account).
      if ((e as { code?: string }).code === 'P2003')
        throw new GraphQLError('ACCOUNT_IN_USE', {
          extensions: { code: 'ACCOUNT_IN_USE' },
        });
      throw e;
    }
  }

  async ownedIds(householdId: string, ids: string[]): Promise<string[]> {
    const rows = await this.db.account.findMany({
      where: { householdId, id: { in: ids } },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }
}
