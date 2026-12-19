import 'reflect-metadata';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AccountsService } from '@hl/accounts/server';
import type { CategorizationService } from '@hl/categorization/server';
import type { LedgerService, NewTransaction } from '@hl/ledger/server';
import type { MessagingService } from '@hl/messaging/server';
import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BATCH_SIZE } from '../shared/index.js';
import { ImportConsumer } from './import.consumer.js';
import { ImportProcessor } from './import.processor.js';
import { ParserRegistry } from './parsers/registry.js';
import {
  FAKE_ROWS,
  MAX_FAKE_DOMESTIC,
  MemoryJobs,
  OTSAR_FAKE_NEXT,
  maxBuffer,
  otsarBuffer,
  xlsxBuffer,
} from './testing.js';
import type { WorkerOptions } from './options.js';

const HH = 'hh-a';
const ACC = 'acc-1';
const FILE = '11111111-1111-4111-8111-111111111111.csv';
const XLSX = '22222222-2222-4222-8222-222222222222.xlsx';

Logger.overrideLogger(false);
let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'hl-proc-'));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

const opts = (): WorkerOptions => ({
  databaseUrl: 'x',
  uploadDir: dir,
  maxAttempts: 3,
  backoffMs: 1,
  prefetch: 2,
  fileRetentionMs: 1000,
  cleanupIntervalMs: 0,
});

async function setup(
  over: {
    accounts?: unknown[];
    rules?: unknown[];
    publish?: () => Promise<void>;
  } = {},
) {
  const jobs = new MemoryJobs();
  const stored = new Map<string, NewTransaction>();
  const batches: number[] = [];
  const ledger = {
    insertMany: vi.fn(async (_t: unknown, rows: NewTransaction[]) => {
      batches.push(rows.length);
      let n = 0;
      for (const r of rows) {
        const k = `${r.accountId}|${r.dedupeKey}`;
        if (!stored.has(k)) {
          stored.set(k, r);
          n++;
        }
      }
      return n;
    }),
    countByImportJob: vi.fn(
      async (_t: unknown, id: string) =>
        [...stored.values()].filter((r) => r.importJobId === id).length,
    ),
  };
  const messaging = { publish: vi.fn(over.publish ?? (async () => {})) };
  const accounts = {
    list: vi.fn(
      async () =>
        over.accounts ?? [{ id: ACC, currency: 'ILS', importSource: null }],
    ),
  };
  const categorization = { activeRules: vi.fn(async () => over.rules ?? []) };
  const processor = new ImportProcessor(
    jobs,
    accounts as unknown as AccountsService,
    ledger as unknown as LedgerService,
    categorization as unknown as CategorizationService,
    messaging as unknown as MessagingService,
    new ParserRegistry(),
    opts(),
  );
  const job = (filePath: string | null = FILE, source: string | null = null) =>
    jobs.create(HH, { accountId: ACC, source, filePath: filePath as string });
  return { jobs, stored, batches, ledger, messaging, processor, job };
}

const csv = (...lines: string[]) =>
  writeFile(join(dir, FILE), ['Date,Description,Amount', ...lines].join('\n'));
const events = (m: { publish: { mock: { calls: unknown[][] } } }) =>
  m.publish.mock.calls.map((c) => c[0]);

describe('ImportProcessor.process', () => {
  it('imports, categorizes by rules (Hebrew too), counts, and publishes started/progress/completed', async () => {
    await csv(
      '05/03/2026,Cafe Roma,"-12,50"',
      '06/03/2026,שופרסל דיל,-80.00',
      '07/03/2026,Mystery,-1',
      'bad date,x,1',
    );
    const { processor, jobs, stored, messaging, job } = await setup({
      rules: [
        {
          id: 'r1',
          match: 'contains',
          pattern: 'שופרסל',
          categoryId: 'groceries',
          priority: 1,
        },
      ],
    });
    const j = await job();
    await processor.process(j.id);

    expect(jobs.jobs[0]).toMatchObject({
      status: 'completed',
      total: 4,
      inserted: 3,
      duplicates: 0,
      failed: 1,
      errors: [{ row: 5, code: 'ROW_INVALID_DATE' }],
    });
    const rows = [...stored.values()];
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.description === 'שופרסל דיל')).toMatchObject({
      categoryId: 'groceries',
      amount: -80,
      currency: 'ILS',
      importJobId: j.id,
      accountId: ACC,
    });
    expect(
      rows.find((r) => r.description === 'Mystery')!.categoryId,
    ).toBeNull();
    expect(events(messaging)).toEqual([
      'ingestion.import.started',
      'ingestion.import.progress',
      'ingestion.import.completed',
    ]);
    expect(messaging.publish).toHaveBeenLastCalledWith(
      'ingestion.import.completed',
      {
        householdId: HH,
        importJobId: j.id,
        total: 4,
        inserted: 3,
        duplicates: 0,
        failed: 1,
      },
    );
  });

  it('keeps two identical same-day purchases, and re-importing inserts 0 new rows', async () => {
    await csv('05/03/2026,Cafe Roma,-12.50', '05/03/2026,Cafe Roma,-12.50');
    const { processor, jobs, stored, job } = await setup();
    await processor.process((await job()).id);
    expect(stored.size).toBe(2);
    await processor.process((await job()).id);
    expect(stored.size).toBe(2);
    expect(jobs.jobs[1]).toMatchObject({
      status: 'completed',
      inserted: 0,
      duplicates: 2,
    });
  });

  it('a retried run reports what the job really inserted, not its earlier rows as duplicates', async () => {
    await csv('05/03/2026,Cafe Roma,-12.50', '06/03/2026,Shufersal,-30.00');
    const { processor, jobs, stored, job } = await setup();
    const { id } = await job();
    await processor.process(id);
    // the first attempt died after its rows were written but before the job completed
    Object.assign(jobs.jobs[0]!, { status: 'processing' });
    await processor.process(id);
    expect(stored.size).toBe(2);
    expect(jobs.jobs[0]).toMatchObject({
      status: 'completed',
      inserted: 2,
      duplicates: 0,
    });
  });

  it('inserts in batches of 500 with per-batch counts and one progress event per batch', async () => {
    const lines = Array.from(
      { length: BATCH_SIZE * 2 + 1 },
      (_, i) => `01/02/2026,Item ${i},-${i + 1}.00`,
    );
    await csv(...lines);
    const { processor, jobs, batches, messaging, job } = await setup();
    await processor.process((await job()).id);
    expect(batches).toEqual([500, 500, 1]);
    expect(jobs.jobs[0]).toMatchObject({ inserted: 1001, total: 1001 });
    expect(
      events(messaging).filter((e) => e === 'ingestion.import.progress'),
    ).toHaveLength(3);
  });

  it('reads an xlsx and honours an explicit source and the account import source', async () => {
    await writeFile(join(dir, XLSX), await xlsxBuffer(FAKE_ROWS));
    const a = await setup();
    await a.processor.process((await a.job(XLSX, 'generic')).id);
    expect(a.jobs.jobs[0]).toMatchObject({ status: 'completed', inserted: 4 });
    const b = await setup({
      accounts: [{ id: ACC, currency: 'USD', importSource: 'generic' }],
    });
    await b.processor.process((await b.job(XLSX)).id);
    expect([...b.stored.values()][0]!.currency).toBe('USD');
    const c = await setup({
      accounts: [{ id: ACC, currency: 'ILS', importSource: 'retired-source' }],
    });
    await c.processor.process((await c.job(XLSX)).id);
    expect(c.jobs.jobs[0]!.status).toBe('completed');
  });

  it('auto-detects a Max export, imports both tables, and keeps instalments across statements and re-imports', async () => {
    const first = '33333333-3333-4333-8333-333333333333.xlsx';
    const second = '44444444-4444-4444-8444-444444444444.xlsx';
    await writeFile(join(dir, first), await maxBuffer());
    // The next month's statement: the furniture plan's following instalment, same purchase date and amount.
    const plan = MAX_FAKE_DOMESTIC.find((t) => t.type === 'תשלומים')!;
    await writeFile(
      join(dir, second),
      await maxBuffer(
        [{ ...plan, notes: 'תשלום 4 מתוך 12', chargeDate: '02-03-2026' }],
        [],
      ),
    );
    const a = await setup();

    await a.processor.process((await a.job(first)).id); // no source: detected
    expect(a.jobs.jobs[0]).toMatchObject({
      status: 'completed',
      total: 8,
      inserted: 8,
      duplicates: 0,
      failed: 0,
      errors: [],
    });
    const stored = (description: string) =>
      [...a.stored.values()].filter((r) => r.description === description);
    expect(stored('ריהוט דמה')).toMatchObject([
      { date: '2026-02-02', amount: -83.33, currency: 'ILS' },
    ]);
    expect(stored('החזר דמה')).toMatchObject([{ amount: 25 }]);
    expect(stored('Demo Stream Inc')).toMatchObject([{ amount: -345.6 }]);
    expect(stored('קפה דוגמה')).toHaveLength(2); // identical same-day purchases both survive

    await a.processor.process((await a.job(second)).id);
    expect(a.jobs.jobs[1]).toMatchObject({ inserted: 1, duplicates: 0 });
    expect(stored('ריהוט דמה').map((r) => r.date)).toEqual([
      '2026-02-02',
      '2026-03-02',
    ]);

    await a.processor.process((await a.job(first)).id); // the same file again
    expect(a.jobs.jobs[2]).toMatchObject({ inserted: 0, duplicates: 8 });
    expect(a.stored.size).toBe(9);
  });

  it('auto-detects an Otsar Ha-Hayal export; a re-import inserts nothing and an overlapping export only the new movements', async () => {
    const first = '55555555-5555-4555-8555-555555555555.xlsx';
    const second = '66666666-6666-4666-8666-666666666666.xlsx';
    await writeFile(join(dir, first), await otsarBuffer());
    await writeFile(join(dir, second), await otsarBuffer(OTSAR_FAKE_NEXT));
    const a = await setup();

    await a.processor.process((await a.job(first)).id); // no source: detected
    expect(a.jobs.jobs[0]).toMatchObject({
      status: 'completed',
      total: 7,
      inserted: 7,
      duplicates: 0,
      failed: 0,
      errors: [],
    });
    const stored = (description: string) =>
      [...a.stored.values()].filter((r) => r.description === description);
    expect(stored('שיק דמה')).toMatchObject([
      { date: '2026-01-10', amount: -250.1, currency: 'ILS' },
    ]);
    expect(stored('שכר עבודה דמה')).toMatchObject([{ amount: 9000 }]);
    expect(stored('עמלת דמה')).toHaveLength(2); // identical same-day fees both survive

    // The next export repeats the last two movements and adds the next month's salary and card charge.
    await a.processor.process((await a.job(second)).id);
    expect(a.jobs.jobs[1]).toMatchObject({ inserted: 2, duplicates: 2 });
    expect(stored('שכר עבודה דמה').map((r) => r.date)).toEqual([
      '2026-01-05',
      '2026-02-05',
    ]);

    await a.processor.process((await a.job(first)).id); // the same file again
    expect(a.jobs.jobs[2]).toMatchObject({ inserted: 0, duplicates: 7 });
    expect(a.stored.size).toBe(9);
  });

  it('completes a file with only bad rows (counts them, inserts nothing)', async () => {
    await csv('nope,x,1');
    const { processor, jobs, ledger, job } = await setup();
    await processor.process((await job()).id);
    expect(ledger.insertMany).not.toHaveBeenCalled();
    expect(jobs.jobs[0]).toMatchObject({
      status: 'completed',
      total: 1,
      failed: 1,
      inserted: 0,
    });
  });

  it('truncates the stored error report', async () => {
    await csv(...Array.from({ length: 1005 }, () => 'bad,x,1'));
    const { processor, jobs, job } = await setup();
    await processor.process((await job()).id);
    expect(jobs.jobs[0]!.errors).toHaveLength(1000);
    expect(jobs.jobs[0]!.failed).toBe(1005);
  });

  it('skips unknown and already-finished jobs (redelivery)', async () => {
    const { processor, jobs, messaging, job } = await setup();
    await processor.process('missing');
    const j = await job();
    jobs.jobs[0]!.status = 'completed';
    await processor.process(j.id);
    expect(messaging.publish).not.toHaveBeenCalled();
  });

  it('throws on unexpected problems so the queue retries (corrupt file, missing account/file, no parser)', async () => {
    const run = async (
      o: Parameters<typeof setup>[0],
      file: string | null,
      content?: string,
    ) => {
      if (content !== undefined) await writeFile(join(dir, FILE), content);
      const s = await setup(o);
      return s.processor.process((await s.job(file)).id);
    };
    await writeFile(join(dir, XLSX), 'not a zip');
    await expect(run({}, XLSX)).rejects.toThrow();
    await expect(run({ accounts: [] }, FILE, 'x')).rejects.toThrow(
      'no account',
    );
    await expect(run({}, null)).rejects.toThrow('no file');
    await expect(run({}, FILE, 'foo,bar\n1,2')).rejects.toThrow('No parser');
    await expect(
      run({}, '33333333-3333-4333-8333-333333333333.csv'),
    ).rejects.toThrow();
  });

  it('does not fail the import when publishing events fails', async () => {
    await csv('05/03/2026,Cafe,-1');
    const { processor, jobs, job } = await setup({
      publish: async () => {
        throw new Error('broker down');
      },
    });
    await processor.process((await job()).id);
    expect(jobs.jobs[0]!.status).toBe('completed');
  });
});

describe('ImportProcessor.markDead', () => {
  it('fails the job and publishes ingestion.import.failed', async () => {
    const { processor, jobs, messaging, job } = await setup();
    const j = await job();
    await processor.markDead({ importJobId: j.id }, new Error('boom'));
    expect(jobs.jobs[0]).toMatchObject({
      status: 'failed',
      error: 'IMPORT_PROCESSING_FAILED',
    });
    expect(messaging.publish).toHaveBeenCalledWith('ingestion.import.failed', {
      householdId: HH,
      importJobId: j.id,
      error: 'IMPORT_PROCESSING_FAILED',
    });
  });

  it('ignores malformed payloads, unknown jobs and jobs that already completed', async () => {
    const { processor, jobs, messaging, job } = await setup();
    await processor.markDead(undefined, new Error('x'));
    await processor.markDead({}, new Error('x'));
    await processor.markDead({ importJobId: 'missing' }, new Error('x'));
    const j = await job();
    jobs.jobs[0]!.status = 'completed';
    await processor.markDead({ importJobId: j.id }, new Error('x'));
    expect(jobs.jobs[0]!.status).toBe('completed');
    expect(messaging.publish).not.toHaveBeenCalled();
  });
});

describe('ImportConsumer', () => {
  it('consumes imports.process with prefetch/backoff and routes dead letters to markDead', async () => {
    const consume = vi.fn(async () => {});
    const processor = {
      process: vi.fn(async () => {}),
      markDead: vi.fn(async () => {}),
    };
    await new ImportConsumer(
      { consume } as unknown as MessagingService,
      processor as unknown as ImportProcessor,
      opts(),
    ).onApplicationBootstrap();
    const [config, handler] = consume.mock.calls[0] as unknown as [
      Record<string, unknown> & { onDead: (p: unknown, e: unknown) => unknown },
      (p: unknown) => Promise<void>,
    ];
    expect(config).toMatchObject({
      name: 'imports',
      bindings: ['imports.process'],
      maxAttempts: 3,
      backoffMs: 1,
      prefetch: 2,
    });
    await handler({ importJobId: 'j1' });
    expect(processor.process).toHaveBeenCalledWith('j1');
    await expect(handler({})).rejects.toThrow('Malformed');
    await expect(handler(null)).rejects.toThrow('Malformed');
    await config.onDead({ importJobId: 'j1' }, new Error('x'));
    expect(processor.markDead).toHaveBeenCalledWith(
      { importJobId: 'j1' },
      expect.any(Error),
    );
  });
});
