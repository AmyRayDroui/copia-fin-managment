import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import { accountTypes } from '../shared/index.js';
import {
  AccountsRepository,
  type AccountData,
  type AccountView,
  type OpeningBalance,
} from './accounts.repository.js';

/** Client input: `type` is validated against the known account types before it reaches the repository. */
export interface AccountInput {
  name: string;
  type: string;
  currency: string;
  importSource?: string | null;
}

const MAX_BALANCE = 999_999_999_999.99; // fits NUMERIC(14,2)

const fail = (code: string) => new GraphQLError(code, { extensions: { code } });

function validate(data: Partial<AccountInput>): Partial<AccountData> {
  const out = { ...data };
  if (out.name !== undefined) {
    out.name = out.name.trim();
    if (out.name === '' || out.name.length > 100) throw fail('INVALID_ACCOUNT');
  }
  if (
    out.type !== undefined &&
    !(accountTypes as readonly string[]).includes(out.type)
  )
    throw fail('INVALID_ACCOUNT');
  if (out.currency !== undefined && !/^[A-Z]{3}$/.test(out.currency))
    throw fail('INVALID_ACCOUNT');
  if (out.importSource != null && out.importSource.length > 50)
    throw fail('INVALID_ACCOUNT');
  return out as Partial<AccountData>;
}

/**
 * Every method takes the tenant from the auth context; ids from clients are only ever matched inside it.
 * A household has one currency, that of its oldest account: totals add amounts across accounts
 * without converting (SPEC §14), so a second currency would make them wrong.
 */
@Injectable()
export class AccountsService {
  constructor(
    @Inject(AccountsRepository) private readonly repo: AccountsRepository,
  ) {}

  list(tenant: TenantContext): Promise<AccountView[]> {
    return this.repo.list(tenant.householdId);
  }

  async create(
    tenant: TenantContext,
    data: AccountInput,
  ): Promise<AccountView> {
    const account = validate(data) as AccountData;
    const [oldest] = await this.list(tenant);
    if (oldest && oldest.currency !== account.currency)
      throw fail('CURRENCY_MISMATCH');
    return this.repo.create(tenant.householdId, account);
  }

  async update(
    tenant: TenantContext,
    id: string,
    data: Partial<AccountInput>,
  ): Promise<AccountView> {
    // GraphQL sends null for an explicit null; name/type/currency are not clearable, so null = unchanged.
    const patch: Partial<AccountInput> = { ...data };
    for (const k of ['name', 'type', 'currency'] as const)
      if (patch[k] == null) delete patch[k];
    const valid = validate(patch);
    if (valid.currency !== undefined) {
      const accounts = await this.list(tenant);
      const current = accounts.find((a) => a.id === id);
      if (!current) throw fail('ACCOUNT_NOT_FOUND');
      // Keeping its own currency is fine (accounts from before this rule can still be renamed).
      if (![current.currency, accounts[0]!.currency].includes(valid.currency))
        throw fail('CURRENCY_MISMATCH');
    }
    const updated = await this.repo.update(tenant.householdId, id, valid);
    if (!updated) throw fail('ACCOUNT_NOT_FOUND');
    return updated;
  }

  /** Null forgets it; the account then has no balance. */
  async setOpening(
    tenant: TenantContext,
    id: string,
    opening: OpeningBalance | null,
  ): Promise<AccountView> {
    if (opening) {
      const { balance, date } = opening;
      const d = new Date(date);
      if (
        !(Math.abs(balance) <= MAX_BALANCE) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        Number.isNaN(d.getTime()) ||
        d.toISOString().slice(0, 10) !== date
      )
        throw fail('INVALID_ACCOUNT');
    }
    const updated = await this.repo.setOpening(tenant.householdId, id, opening);
    if (!updated) throw fail('ACCOUNT_NOT_FOUND');
    return updated;
  }

  async delete(tenant: TenantContext, id: string): Promise<boolean> {
    if (!(await this.repo.delete(tenant.householdId, id)))
      throw fail('ACCOUNT_NOT_FOUND');
    return true;
  }

  /** For other domains (ledger): throws ACCOUNT_NOT_FOUND unless every id is an account of this household. */
  async assertOwned(tenant: TenantContext, ids: string[]): Promise<void> {
    const unique = [...new Set(ids)];
    const owned = await this.repo.ownedIds(tenant.householdId, unique);
    if (owned.length !== unique.length) throw fail('ACCOUNT_NOT_FOUND');
  }
}
