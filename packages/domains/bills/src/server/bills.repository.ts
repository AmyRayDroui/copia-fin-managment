import type { OccurrenceStatus, Schedule } from '../shared/index.js';

export interface BillData extends Schedule {
  name: string;
  /** null = any account. */
  accountId: string | null;
  categoryId: string | null;
  /** Positive. */
  expectedAmount: number;
  isEstimate: boolean;
  /** Text in the payment's description. */
  matchPattern: string | null;
}
export interface BillView extends BillData {
  id: string;
}
export interface OccurrenceView {
  id: string;
  dueDate: string;
  status: OccurrenceStatus;
  transactionId: string | null;
  rejected: string[];
  bill: BillView;
}
export type MatchResult = 'matched' | 'taken' | 'gone';

/** Persistence boundary of bills. Every method but one is scoped by householdId (first argument). */
export abstract class BillsRepository {
  /** All or nothing, and the other methods join it. */
  abstract transaction<T>(fn: () => Promise<T>): Promise<T>;
  /** For the worker: bills of every household, in id order. */
  abstract page(
    after: string | null,
    take: number,
  ): Promise<{ id: string; householdId: string }[]>;

  abstract list(householdId: string): Promise<BillView[]>;
  /** Locks the bill until the transaction ends, so its occurrences follow one schedule at a time. */
  abstract lock(householdId: string, id: string): Promise<BillView | null>;
  abstract create(householdId: string, data: BillData): Promise<BillView>;
  abstract update(
    householdId: string,
    id: string,
    data: BillData,
  ): Promise<BillView>;
  abstract delete(householdId: string, id: string): Promise<boolean>;

  /** Oldest first. */
  abstract occurrences(
    householdId: string,
    range: { from: string; to: string; onlyDue?: boolean },
  ): Promise<OccurrenceView[]>;
  abstract findOccurrence(
    householdId: string,
    id: string,
  ): Promise<OccurrenceView | null>;
  abstract dueDatesOf(householdId: string, billId: string): Promise<string[]>;
  /** Dates it already has are left alone. Returns how many were added. */
  abstract addOccurrences(
    householdId: string,
    billId: string,
    dueDates: string[],
  ): Promise<number>;
  /** Removes the ones that are neither paid nor skipped. */
  abstract deleteDue(householdId: string, billId: string): Promise<void>;

  /** `onlyDue`: leave it when someone settled it in the meantime (`gone`). */
  abstract match(
    householdId: string,
    id: string,
    transactionId: string,
    options?: { onlyDue?: boolean },
  ): Promise<MatchResult>;
  abstract close(
    householdId: string,
    id: string,
    as: 'paid' | 'skipped',
  ): Promise<void>;
  /** Due again; `reject` is never matched to it again. */
  abstract reopen(
    householdId: string,
    id: string,
    reject: string | null,
  ): Promise<void>;
  /** Which of these transactions already pay a bill. */
  abstract matchedAmong(
    householdId: string,
    transactionIds: string[],
  ): Promise<string[]>;

  abstract dismissed(householdId: string): Promise<string[]>;
  /** Idempotent. */
  abstract dismiss(householdId: string, key: string): Promise<void>;
}
