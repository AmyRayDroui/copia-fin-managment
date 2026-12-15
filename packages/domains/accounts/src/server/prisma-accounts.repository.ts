import type { PrismaClient } from '@hl/db';
import type { OnModuleDestroy } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import {
  AccountsRepository,
  type AccountData,
  type AccountView,
} from './accounts.repository.js';

const select = {
  id: true,
  name: true,
  type: true,
  currency: true,
  importSource: true,
} as const;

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

  list(householdId: string): Promise<AccountView[]> {
    return this.db.account.findMany({
      where: { householdId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select,
    });
  }

  create(householdId: string, data: AccountData): Promise<AccountView> {
    return this.db.account.create({ data: { ...data, householdId }, select });
  }

  async update(
    householdId: string,
    id: string,
    data: Partial<AccountData>,
  ): Promise<AccountView | null> {
    const { count } = await this.db.account.updateMany({
      where: { id, householdId },
      data,
    });
    if (count === 0) return null;
    return this.db.account.findFirst({ where: { id, householdId }, select });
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
