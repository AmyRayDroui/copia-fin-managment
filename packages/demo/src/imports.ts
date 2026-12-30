import { addTransactions, remove } from './ledger.js';
import { newTx } from './seed.js';
import {
  find,
  typed,
  typedAll,
  type DemoState,
  type Operations,
  type Row,
} from './state.js';

/** Rows of a CSV import: `date,description,amount` after a header; anything else is a row error. */
export function parseCsv(text: string) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  const rows: { date: string; description: string; amount: number }[] = [];
  const errors: { row: number; code: string }[] = [];
  lines.slice(1).forEach((line, i) => {
    const [date = '', description = '', amount = ''] = line
      .split(',')
      .map((c) => c.trim());
    const row = i + 2;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
      errors.push({ row, code: 'ROW_INVALID_DATE' });
    else if (description === '')
      errors.push({ row, code: 'ROW_MISSING_DESCRIPTION' });
    else if (amount === '' || !Number.isFinite(Number(amount)))
      errors.push({ row, code: 'ROW_INVALID_AMOUNT' });
    else rows.push({ date, description, amount: Number(amount) });
  });
  return { rows, errors };
}

export const importOperations = (s: DemoState): Operations => ({
  ImportJobs: () => ({ importJobs: typedAll('ImportJob', s.jobs) }),
  RollbackImport: (v) => {
    const job = find(s.jobs, v['id']);
    job['rolledBack'] = true;
    remove(s, (t) => t.importJobId === job.id);
    s.touched();
    return { rollbackImport: typed('ImportJob', job) };
  },
});

/** Queued, started, progress, completed: the same events as the worker, on a timer. */
export function createUpload(s: DemoState) {
  const progress = (importJobId: string, event: string, extra = {}) =>
    s.emit('ImportProgress', {
      __typename: 'ImportProgress',
      importJobId,
      event,
      total: null,
      inserted: null,
      duplicates: null,
      failed: null,
      error: null,
      ...extra,
    });

  function finish(job: Row, file: string) {
    const accountId = String(job['accountId']);
    const { rows, errors } = parseCsv(file);
    const known = new Set(
      s.transactions.map(
        (t) => `${t.accountId}|${t.date}|${t.description}|${t.amount}`,
      ),
    );
    const fresh = rows.filter((r) => {
      const key = `${accountId}|${r.date}|${r.description}|${r.amount}`;
      return !known.has(key) && known.add(key);
    });
    addTransactions(
      s,
      fresh.map((r) =>
        newTx({ id: s.nextId('tx'), accountId, importJobId: job.id, ...r }),
      ),
    );
    const counts = {
      total: rows.length + errors.length,
      inserted: fresh.length,
      duplicates: rows.length - fresh.length,
      failed: errors.length,
    };
    Object.assign(job, {
      ...counts,
      status: 'completed',
      errors,
      finishedAt: new Date().toISOString(),
    });
    progress(job.id, 'completed', counts);
    s.touched();
  }

  return async (upload: {
    file: { text(): Promise<string> };
    accountId: string;
    source?: string;
  }): Promise<{ id: string }> => {
    const text = await upload.file.text();
    const job: Row = {
      id: s.nextId('job'),
      accountId: upload.accountId,
      source: upload.source || null,
      status: 'queued',
      total: 0,
      inserted: 0,
      duplicates: 0,
      failed: 0,
      errors: [],
      error: null,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      rolledBack: false,
    };
    s.jobs.unshift(job);
    setTimeout(() => {
      Object.assign(job, {
        status: 'processing',
        startedAt: new Date().toISOString(),
      });
      progress(job.id, 'started');
    }, s.stepMs);
    setTimeout(() => {
      const total = Math.max(2, parseCsv(text).rows.length);
      const inserted = Math.floor(total / 2);
      Object.assign(job, { total, inserted });
      progress(job.id, 'progress', {
        total,
        inserted,
        duplicates: 0,
        failed: 0,
      });
    }, s.stepMs * 2);
    setTimeout(() => finish(job, text), s.stepMs * 3);
    return { id: job.id };
  };
}
