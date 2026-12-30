import { describe, expect, it } from 'vitest';
import {
  canRollback,
  hasErrorReport,
  isRunning,
  omittedErrors,
  progressOf,
  sortJobs,
  type ImportJob,
} from './jobs.js';

const job = (over: Partial<ImportJob> = {}): ImportJob => ({
  id: 'j',
  accountId: 'a',
  source: null,
  status: 'completed',
  total: 10,
  inserted: 8,
  duplicates: 1,
  failed: 1,
  errors: [],
  error: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  startedAt: null,
  finishedAt: null,
  rolledBack: false,
  ...over,
});

describe('import job helpers', () => {
  it('sorts newest first without mutating', () => {
    const jobs = [
      job({ id: 'old', createdAt: '2026-01-01T00:00:00Z' }),
      job({ id: 'new' }),
    ];
    expect(sortJobs(jobs).map((j) => j.id)).toEqual(['new', 'old']);
    expect(jobs[0]!.id).toBe('old');
  });

  it('progress is the processed share, capped at 1; completed is 1, unsized is 0', () => {
    expect(
      progressOf(
        job({ status: 'processing', inserted: 2, duplicates: 1, failed: 1 }),
      ),
    ).toBe(0.4);
    expect(progressOf(job({ status: 'processing', total: 0 }))).toBe(0);
    expect(progressOf(job({ status: 'processing', inserted: 99 }))).toBe(1);
    expect(progressOf(job({ status: 'completed', inserted: 0 }))).toBe(1);
  });

  it('knows what is running and what can be rolled back', () => {
    expect(isRunning(job({ status: 'queued' }))).toBe(true);
    expect(isRunning(job({ status: 'processing' }))).toBe(true);
    expect(isRunning(job())).toBe(false);
    expect(canRollback(job())).toBe(true);
    expect(canRollback(job({ rolledBack: true }))).toBe(false);
    expect(canRollback(job({ status: 'failed' }))).toBe(false);
    expect(canRollback(job({ status: 'processing' }))).toBe(false);
  });

  it('reports the error report and rows left out of it', () => {
    expect(hasErrorReport(job())).toBe(false);
    const withErrors = job({
      failed: 5,
      errors: [{ row: 2, code: 'ROW_INVALID_DATE' }],
    });
    expect(hasErrorReport(withErrors)).toBe(true);
    expect(omittedErrors(withErrors)).toBe(4);
    expect(omittedErrors(job({ failed: 0 }))).toBe(0);
  });
});
