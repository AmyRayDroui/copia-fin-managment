import type { TransactionView } from './ledger.repository.js';
import type { CardDay, CardFile, Debit, Pair } from './suggestions.js';

/** Persistence boundary of transfer suggestions. Every method is scoped by householdId (first argument). */
export abstract class SuggestionsRepository {
  /**
   * Opposite amounts in two accounts within the window, at least one side not yet a transfer and
   * none paired. Closest dates first, then newest.
   */
  abstract pairs(householdId: string): Promise<Pair[]>;
  /** Regular money out of accounts that are not cards, newest first. */
  abstract debits(householdId: string): Promise<Debit[]>;
  /** Regular card rows per day. */
  abstract cardDays(householdId: string): Promise<CardDay[]>;
  /** Regular card rows per imported file. */
  abstract cardFiles(householdId: string): Promise<CardFile[]>;
  abstract transactions(
    householdId: string,
    ids: string[],
  ): Promise<TransactionView[]>;
  abstract dismissed(householdId: string): Promise<string[]>;
  /** Idempotent. */
  abstract dismiss(householdId: string, key: string): Promise<void>;
}
