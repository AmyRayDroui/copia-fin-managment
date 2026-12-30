import type { ImportStatus, RowError } from '../shared/index.js';

export interface ImportJobView {
  id: string;
  accountId: string;
  source: string | null;
  status: ImportStatus;
  total: number;
  inserted: number;
  duplicates: number;
  failed: number;
  errors: RowError[];
  error: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  rolledBackAt: Date | null;
}
/** Worker-side view: also carries the tenant and the stored file name. */
export interface ImportJobRecord extends ImportJobView {
  householdId: string;
  filePath: string | null;
}

/** Persistence boundary of ingestion. Tenant-facing methods take householdId first. */
export abstract class ImportJobRepository {
  abstract create(
    householdId: string,
    data: { accountId: string; source: string | null; filePath: string },
  ): Promise<ImportJobView>;
  abstract list(householdId: string, take: number): Promise<ImportJobView[]>;
  abstract get(householdId: string, id: string): Promise<ImportJobView | null>;
  /** True when the job was completed/failed and not yet rolled back. */
  /** Runs `fn` in one DB transaction; repositories (ledger too) called from it join it. */
  abstract transaction<T>(fn: () => Promise<T>): Promise<T>;
  /** Overwrites the inserted/duplicate counters (final reconciliation of a possibly retried run). */
  abstract setCounts(
    id: string,
    c: { inserted: number; duplicates: number },
  ): Promise<void>;
  abstract markRolledBack(householdId: string, id: string): Promise<boolean>;

  // Worker side: the job id comes from our own queue message, and the tenant is read from the row.
  abstract findById(id: string): Promise<ImportJobRecord | null>;
  abstract markProcessing(id: string): Promise<void>;
  /** Resets counts (an attempt may be a retry) and records the parsed totals. */
  abstract start(id: string, total: number, failed: number): Promise<void>;
  abstract addCounts(
    id: string,
    delta: { inserted: number; duplicates: number },
  ): Promise<void>;
  abstract complete(id: string, errors: RowError[]): Promise<void>;
  /** No-op (false) if the job already completed. */
  abstract fail(id: string, error: string): Promise<boolean>;
  /** Finished jobs older than `before` that still have a file. */
  abstract staleFiles(
    before: Date,
  ): Promise<{ id: string; filePath: string }[]>;
  abstract clearFile(id: string): Promise<void>;
  /** Which of these stored names a job still has. */
  abstract knownFiles(names: string[]): Promise<string[]>;
}
