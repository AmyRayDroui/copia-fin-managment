import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import { accountTypes } from '../shared/index.js';
import {
  AccountsRepository,
  type AccountData,
  type AccountView,
} from './accounts.repository.js';

/** Client input: `type` is validated against the known account types before it reaches the repository. */
export interface AccountInput {
  name: string;
  type: string;
  currency: string;
  importSource?: string | null;
}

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

/** Every method takes the tenant from the auth context; ids from clients are only ever matched inside it. */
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
    return this.repo.create(tenant.householdId, validate(data) as AccountData);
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
    const updated = await this.repo.update(
      tenant.householdId,
      id,
      validate(patch),
    );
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
