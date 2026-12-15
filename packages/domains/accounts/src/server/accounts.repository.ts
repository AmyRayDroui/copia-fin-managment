import type { AccountType } from '../shared/index.js';

export interface AccountView {
  id: string;
  name: string;
  type: AccountType;
  currency: string;
  importSource: string | null;
}
export interface AccountData {
  name: string;
  type: AccountType;
  currency: string;
  importSource?: string | null;
}

/** Persistence boundary of accounts. Every method is scoped by householdId (first argument). */
export abstract class AccountsRepository {
  abstract list(householdId: string): Promise<AccountView[]>;
  abstract create(householdId: string, data: AccountData): Promise<AccountView>;
  /** Null when the account is not in this household. */
  abstract update(
    householdId: string,
    id: string,
    data: Partial<AccountData>,
  ): Promise<AccountView | null>;
  /** False when not found in this household. Throws ACCOUNT_IN_USE while transactions reference it. */
  abstract delete(householdId: string, id: string): Promise<boolean>;
  /** Which of `ids` belong to the household. */
  abstract ownedIds(householdId: string, ids: string[]): Promise<string[]>;
}
