import { AccountsService } from '@hl/accounts/server';
import { round2 } from '@hl/money';
import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import {
  BalancesRepository,
  type AccountBalanceOn,
  type RecordedCheck,
} from './balances.repository.js';
import { isDay, MAX_AMOUNT } from './ledger.service.js';

const fail = (code: string) => new GraphQLError(code, { extensions: { code } });
export const MAX_DAYS = 400;

export interface BalanceCheck {
  date: string;
  /** What the bank said. */
  balance: number;
  /** The bank's figure minus ours. Shown, never corrected by itself. */
  difference: number;
}
export interface AccountBalance {
  accountId: string;
  /** Null without an opening balance, or before its date. */
  balance: number | null;
  lastCheck: BalanceCheck | null;
}

@Injectable()
export class BalancesService {
  constructor(
    @Inject(BalancesRepository) private readonly repo: BalancesRepository,
    @Inject(AccountsService) private readonly accounts: AccountsService,
  ) {}

  /** For net worth: see `BalancesRepository.on`. */
  async on(tenant: TenantContext, days: string[]): Promise<AccountBalanceOn[]> {
    if (days.length > MAX_DAYS || !days.every(isDay))
      throw fail('INVALID_FILTER');
    return this.repo.on(tenant.householdId, days);
  }

  /** Every account, at the end of `day`. */
  async list(tenant: TenantContext, day: string): Promise<AccountBalance[]> {
    const [accounts, checks] = await Promise.all([
      this.accounts.list(tenant),
      this.repo.latestChecks(tenant.householdId),
    ]);
    const days = [...new Set([day, ...checks.map((c) => c.date)])];
    const known = new Map(
      (await this.on(tenant, days)).map((b) => [
        `${b.accountId}|${b.day}`,
        b.balance,
      ]),
    );
    return accounts.map(({ id }) => {
      const check = checks.find((c) => c.accountId === id);
      const then = check && known.get(`${id}|${check.date}`);
      return {
        accountId: id,
        balance: known.get(`${id}|${day}`) ?? null,
        lastCheck:
          check && then !== undefined
            ? {
                date: check.date,
                balance: check.balance,
                difference: round2(check.balance - then),
              }
            : null,
      };
    });
  }

  /** Records what the bank says, and answers how far off the balance here is. */
  async check(
    tenant: TenantContext,
    check: RecordedCheck,
  ): Promise<BalanceCheck> {
    await this.accounts.assertOwned(tenant, [check.accountId]);
    if (!isDay(check.date) || !(Math.abs(check.balance) <= MAX_AMOUNT))
      throw fail('INVALID_BALANCE');
    const ours = (await this.on(tenant, [check.date])).find(
      (b) => b.accountId === check.accountId,
    );
    if (!ours) throw fail('NO_OPENING_BALANCE');
    await this.repo.saveCheck(tenant.householdId, check);
    return {
      date: check.date,
      balance: check.balance,
      difference: round2(check.balance - ours.balance),
    };
  }
}
