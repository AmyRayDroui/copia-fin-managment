export interface AccountBalanceOn {
  accountId: string;
  /** YYYY-MM-DD */
  day: string;
  balance: number;
}
export interface RecordedCheck {
  accountId: string;
  date: string;
  /** What the bank said. */
  balance: number;
}

/** Persistence boundary of balances. Every method is scoped by householdId (first argument). */
export abstract class BalancesRepository {
  /**
   * Balances at the end of each day: the opening balance plus every later row, with transfers and
   * without drafts.
   * A transfer whose other side was never imported counts for the other account too: a card payment
   * seen only in the bank still lowers what is owed on the card. Accounts without an opening
   * balance, and days before it, are left out.
   */
  abstract on(householdId: string, days: string[]): Promise<AccountBalanceOn[]>;
  /** The latest check of every account. */
  abstract latestChecks(householdId: string): Promise<RecordedCheck[]>;
  /** A second check of the same day replaces the first. */
  abstract saveCheck(householdId: string, check: RecordedCheck): Promise<void>;
}
