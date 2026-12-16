import type { ImportJobsQuery } from '@hl/ingestion/client';

export type ImportJob = ImportJobsQuery['importJobs'][number];

/** Newest first. */
export const sortJobs = (jobs: readonly ImportJob[]) =>
  [...jobs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/** 0..1 of the rows processed so far; a finished job is 1, an unsized one 0. */
export function progressOf(job: ImportJob): number {
  if (job.status === 'completed') return 1;
  if (job.total <= 0) return 0;
  return Math.min(1, (job.inserted + job.duplicates + job.failed) / job.total);
}

export const isRunning = (job: ImportJob) =>
  job.status === 'queued' || job.status === 'processing';

/** Only a finished, successful import that is still in place can be rolled back. */
export const canRollback = (job: ImportJob) =>
  job.status === 'completed' && !job.rolledBack;

export const hasErrorReport = (job: ImportJob) => job.errors.length > 0;

/** Rows that failed but are not in the report (the server caps it). */
export const omittedErrors = (job: ImportJob) =>
  Math.max(0, job.failed - job.errors.length);
