import { describe, expect, it, vi } from 'vitest';
import {
  applyImportProgress,
  isFinished,
  type ImportEvent,
} from './progress.js';

const event = (over: Partial<ImportEvent> = {}): ImportEvent => ({
  importJobId: 'j1',
  event: 'progress',
  total: 10,
  inserted: 4,
  duplicates: null,
  failed: 0,
  error: null,
  ...over,
});
/** A cache that knows one job, or none. */
function cache(job?: Record<string, unknown>) {
  return {
    job,
    identify: vi.fn(({ __typename, id }) => `${__typename}:${id}`),
    modify: vi.fn(
      ({ fields }: { fields: Record<string, (v: unknown) => unknown> }) => {
        if (!job) return false;
        for (const [k, f] of Object.entries(fields)) job[k] = f(job[k]);
        return true;
      },
    ),
  };
}

describe('applyImportProgress', () => {
  it('updates the job and keeps what the event does not say', () => {
    const c = cache({ status: 'queued', total: 0, inserted: 0, duplicates: 3 });
    expect(applyImportProgress(c, event())).toBe(false);
    expect(c.modify.mock.calls[0]![0]).toMatchObject({ id: 'ImportJob:j1' });
    expect(c.job).toMatchObject({
      status: 'processing',
      total: 10,
      inserted: 4,
      duplicates: 3,
    });
  });

  it('asks for the list at the end, and for a job it does not know', () => {
    const done = event({ event: 'completed' });
    expect(applyImportProgress(cache({}), done)).toBe(true);
    expect(applyImportProgress(cache({}), event({ event: 'failed' }))).toBe(
      true,
    );
    const unknown = { ...cache(), identify: () => undefined };
    expect(applyImportProgress(unknown, event())).toBe(true);
    expect(isFinished('completed') && !isFinished('progress')).toBe(true);
  });

  it('ignores an event it does not know', () => {
    const c = cache({});
    expect(applyImportProgress(c, event({ event: 'paused' }))).toBe(false);
    expect(c.modify).not.toHaveBeenCalled();
  });
});
