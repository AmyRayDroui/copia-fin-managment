import 'reflect-metadata';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { AccountsModule, AccountsService } from '@hl/accounts/server';
import {
  CategorizationModule,
  CategorizationService,
} from '@hl/categorization/server';
import { createPrismaClient, type PrismaClient } from '@hl/db';
import { LedgerModule, LedgerService } from '@hl/ledger/server';
import { MessagingModule, MessagingService } from '@hl/messaging/server';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import {
  RabbitMQContainer,
  type StartedRabbitMQContainer,
} from '@testcontainers/rabbitmq';
import { connect } from 'amqplib';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { GraphQLError } from 'graphql';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FileCleanupService } from './file-cleanup.service.js';
import { ImportJobRepository } from './import-job.repository.js';
import { ImportsService } from './imports.service.js';
import {
  IngestionApiModule,
  IngestionWorkerModule,
} from './ingestion.module.js';
import { xlsxBuffer } from './testing.js';

// Upload -> API -> RabbitMQ -> worker -> Postgres, with fake data only.
describe('import pipeline E2E (Postgres + RabbitMQ via testcontainers)', () => {
  let pg: StartedPostgreSqlContainer;
  let rabbit: StartedRabbitMQContainer;
  let db: PrismaClient;
  let app: INestApplication;
  let uploads: string;
  let host: string;
  const A = { householdId: 'hh-a' };
  const B = { householdId: 'hh-b' };
  let accountId: string;
  let foreignAccountId: string;

  beforeAll(async () => {
    [pg, rabbit] = await Promise.all([
      new PostgreSqlContainer('postgres:18-alpine').start(),
      new RabbitMQContainer('rabbitmq:4-alpine')
        .withStartupTimeout(90_000)
        .start(),
    ]);
    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: new URL('../../../../db', import.meta.url),
      env: { ...process.env, DATABASE_URL: pg.getConnectionUri() },
      stdio: 'pipe',
    });
    uploads = await mkdtemp(join(tmpdir(), 'hl-e2e-'));
    const databaseUrl = pg.getConnectionUri();
    const accounts = AccountsModule.registerAsync({
      useFactory: () => ({ databaseUrl }),
    });
    const ledger = LedgerModule.registerAsync({
      imports: [accounts],
      useFactory: () => ({ databaseUrl }),
    });
    const categorization = CategorizationModule.registerAsync({
      imports: [ledger],
      useFactory: () => ({ databaseUrl }),
    });
    const tokens: Record<string, { householdId: string }> = {
      'tok-a': A,
      'tok-b': B,
    };
    const moduleRef = await Test.createTestingModule({
      imports: [
        MessagingModule.forRoot({ url: rabbit.getAmqpUrl() }),
        accounts,
        ledger,
        categorization,
        IngestionApiModule.registerAsync({
          imports: [accounts, ledger],
          useFactory: () => ({
            databaseUrl,
            uploadDir: uploads,
            authenticate: async (h?: string) => {
              const t = tokens[h?.replace('Bearer ', '') ?? ''];
              if (!t)
                throw new GraphQLError('x', {
                  extensions: { code: 'UNAUTHENTICATED' },
                });
              return t;
            },
          }),
        }),
        IngestionWorkerModule.registerAsync({
          imports: [accounts, ledger, categorization],
          useFactory: () => ({
            databaseUrl,
            uploadDir: uploads,
            maxAttempts: 3,
            backoffMs: 200,
            prefetch: 2,
            fileRetentionMs: 0,
            cleanupIntervalMs: 0,
          }),
        }),
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1'); // also starts the worker consumer
    host = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    db = createPrismaClient(databaseUrl);

    accountId = (
      await app
        .get(AccountsService)
        .create(A, { name: 'Main', type: 'bank', currency: 'ILS' })
    ).id;
    foreignAccountId = (
      await app
        .get(AccountsService)
        .create(B, { name: 'Other', type: 'bank', currency: 'ILS' })
    ).id;
    // A Hebrew rule: "שופרסל" -> Groceries
    const groceries = (await app.get(LedgerService).categories(A)).find(
      (c) => c.systemKey === 'groceries',
    )!;
    await app.get(CategorizationService).create(A, {
      match: 'contains',
      pattern: 'שופרסל',
      categoryId: groceries.id,
      priority: 1,
    });
  }, 240_000);

  afterAll(async () => {
    await app?.close();
    await db?.$disconnect();
    await pg?.stop();
    await rabbit?.stop();
    if (uploads) await rm(uploads, { recursive: true, force: true });
  });

  const upload = async (
    name: string,
    content: BlobPart | Buffer,
    token = 'tok-a',
    account = accountId,
  ) => {
    const form = new FormData();
    form.set('file', new Blob([content as BlobPart]), name);
    form.set('accountId', account);
    return fetch(`${host}/imports`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: form,
    });
  };
  const waitForJob = async (id: string, status: string) => {
    for (let i = 0; i < 300; i++) {
      const job = await db.importJob.findUnique({ where: { id } });
      if (job?.status === status) return job;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`job ${id} never became ${status}`);
  };

  const csv = [
    'Date,Description,Amount',
    '05/03/2026,Cafe Roma,"-12,50"',
    '05/03/2026,Cafe Roma,"-12,50"',
    '06/03/2026,שופרסל דיל,"(1,234.56)"',
    'not-a-date,Broken,1',
  ].join('\n');

  it('upload -> worker -> rows in the DB -> job completed; same-day twins survive; rules apply; bad rows reported', async () => {
    const res = await upload('statement.csv', csv);
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const job = await waitForJob(id, 'completed');
    expect(job).toMatchObject({
      householdId: 'hh-a',
      total: 4,
      inserted: 3,
      duplicates: 0,
      failed: 1,
    });
    expect(job.errorReport).toEqual([{ row: 5, code: 'ROW_INVALID_DATE' }]);

    const rows = await db.transaction.findMany({
      where: { importJobId: id },
      orderBy: [{ date: 'asc' }, { description: 'asc' }],
    });
    expect(
      rows.map((r) => [
        r.date.toISOString().slice(0, 10),
        r.description,
        r.amount.toFixed(2),
        r.currency,
      ]),
    ).toEqual([
      ['2026-03-05', 'Cafe Roma', '-12.50', 'ILS'],
      ['2026-03-05', 'Cafe Roma', '-12.50', 'ILS'],
      ['2026-03-06', 'שופרסל דיל', '-1234.56', 'ILS'],
    ]);
    expect(rows[2]!.categoryId).not.toBeNull();
    expect(rows[0]!.categoryId).toBeNull();
    expect(rows.every((r) => r.householdId === 'hh-a')).toBe(true);
  }, 60_000);

  it('re-importing the same file inserts 0 new rows (idempotent)', async () => {
    const before = await db.transaction.count();
    const { id } = (await (await upload('again.csv', csv)).json()) as {
      id: string;
    };
    const job = await waitForJob(id, 'completed');
    expect(job).toMatchObject({ inserted: 0, duplicates: 3, failed: 1 });
    expect(await db.transaction.count()).toBe(before);
  }, 60_000);

  it('imports an xlsx too, and another household cannot import into this account', async () => {
    const buf = await xlsxBuffer([
      ['תאריך', 'תיאור', 'סכום'],
      [new Date('2026-04-01T00:00:00Z'), 'מכולת', -30],
    ]);
    const res = await upload('x.xlsx', buf);
    expect(res.status).toBe(201);
    const job = await waitForJob(
      ((await res.json()) as { id: string }).id,
      'completed',
    );
    expect(job.inserted).toBe(1);
    expect((await upload('x.xlsx', buf, 'tok-b', accountId)).status).toBe(404);
    expect(
      (await upload('x.xlsx', buf, 'tok-b', foreignAccountId)).status,
    ).toBe(201);
  }, 60_000);

  it('rolls back only the rows of that job', async () => {
    // earlier tests leave uploads in flight; let the worker finish so the row counts are stable
    for (let i = 0; i < 300; i++) {
      if (
        !(await db.importJob.count({
          where: { status: { in: ['queued', 'processing'] } },
        }))
      )
        break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const [first, second] = await db.importJob.findMany({
      where: { householdId: 'hh-a' },
      orderBy: { createdAt: 'asc' },
      take: 2,
    });
    const imports = app.get(ImportsService);
    const other = await db.transaction.count({
      where: { importJobId: { not: first!.id } },
    });
    const done = await imports.rollback(A, first!.id);
    expect(done.rolledBackAt).not.toBeNull();
    expect(
      await db.transaction.count({ where: { importJobId: first!.id } }),
    ).toBe(0);
    expect(await db.transaction.count()).toBe(other);
    // the second job only saw duplicates: rolling it back removes nothing
    await imports.rollback(A, second!.id);
    expect(await db.transaction.count()).toBe(other);
    // and a re-import after rollback inserts the rows again
    const { id } = (await (await upload('after.csv', csv)).json()) as {
      id: string;
    };
    expect((await waitForJob(id, 'completed')).inserted).toBe(3);
  }, 60_000);

  it('a rule marks the card payment as a transfer while the bank file is imported', async () => {
    const card = await app.get(AccountsService).create(A, {
      name: 'Rule card',
      type: 'card',
      currency: 'ILS',
    });
    await app.get(CategorizationService).create(A, {
      match: 'contains',
      pattern: 'monthly card',
      transferAccountId: card.id,
      priority: 1,
    });
    const file = [
      'Date,Description,Amount',
      '10/06/2026,Monthly card payment,"-3.000,00"',
      '11/06/2026,Bakery,"-9,00"',
    ];
    const { id } = (await (
      await upload('june.csv', file.join('\n'))
    ).json()) as { id: string };
    await waitForJob(id, 'completed');
    const rows = await db.transaction.findMany({
      where: { importJobId: id },
      orderBy: { date: 'asc' },
    });
    expect(rows).toMatchObject([
      { kind: 'transfer', counterpartAccountId: card.id, categoryId: null },
      { kind: 'regular', counterpartAccountId: null },
    ]);
  }, 60_000);

  it('rollback is atomic: if marking the job fails, the rows and their transfer pair come back', async () => {
    const own = ['Date,Description,Amount', '07/03/2026,Atomic Cafe,"-9,00"'];
    const { id } = (await (
      await upload('atomic.csv', own.join('\n'))
    ).json()) as {
      id: string;
    };
    await waitForJob(id, 'completed');
    const rows = () => db.transaction.count({ where: { importJobId: id } });
    expect(await rows()).toBe(1);

    // Pair the imported row with one that was not part of the import.
    const ledger = app.get(LedgerService);
    const card = await app.get(AccountsService).create(A, {
      name: 'Atomic card',
      type: 'card',
      currency: 'ILS',
    });
    await ledger.insertMany(A, [
      {
        accountId: card.id,
        date: '2026-03-08',
        amount: 9,
        currency: 'ILS',
        description: 'Other side',
        dedupeKey: 'atomic-other-side',
      },
    ]);
    const other = { dedupeKey: 'atomic-other-side' };
    const imported = await db.transaction.findFirstOrThrow({
      where: { importJobId: id },
    });
    const { transferPairId } = await ledger.markTransfer(A, imported.id, {
      pairWithId: (await db.transaction.findFirstOrThrow({ where: other })).id,
    });
    const paired = () => db.transaction.count({ where: { transferPairId } });
    expect(await paired()).toBe(2);

    const imports = app.get(ImportsService);
    // the API module's own job repository (the worker module has another instance)
    const jobs = (imports as unknown as { jobs: ImportJobRepository }).jobs;
    const spy = vi
      .spyOn(jobs, 'markRolledBack')
      .mockRejectedValueOnce(new Error('boom'));
    const publish = vi.spyOn(app.get(MessagingService), 'publish');
    await expect(imports.rollback(A, id)).rejects.toThrow('boom');
    spy.mockRestore();
    expect(await rows()).toBe(1);
    expect(await paired()).toBe(2);
    expect(publish).not.toHaveBeenCalled(); // nothing happened, so nobody is told
    expect(
      (await db.importJob.findUnique({ where: { id } }))?.rolledBackAt,
    ).toBeNull();

    await imports.rollback(A, id);
    publish.mockRestore();
    expect(await rows()).toBe(0);
    expect(
      await db.transaction.findFirstOrThrow({ where: other }),
    ).toMatchObject({ kind: 'transfer', transferPairId: null });
  }, 60_000);

  it('a poison message is retried 3 times, lands in imports.dlq and the job becomes failed', async () => {
    // zip magic bytes pass the upload check, but the workbook is corrupt: the worker throws every attempt
    const res = await upload(
      'poison.xlsx',
      Buffer.concat([
        Buffer.from([0x50, 0x4b, 0x03, 0x04]),
        Buffer.from('garbage'),
      ]),
    );
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const job = await waitForJob(id, 'failed');
    expect(job.error).toBe('IMPORT_PROCESSING_FAILED');

    const conn = await connect(rabbit.getAmqpUrl());
    const ch = await conn.createChannel();
    let dead = null;
    for (let i = 0; i < 50 && !dead; i++) {
      dead = await ch.get('imports.dlq', { noAck: true });
      if (!dead) await new Promise((r) => setTimeout(r, 100));
    }
    await conn.close();
    expect(dead && JSON.parse(dead.content.toString())).toEqual({
      importJobId: id,
    });
    expect(await db.transaction.count({ where: { importJobId: id } })).toBe(0);
  }, 60_000);

  it('removes uploaded files of finished jobs (cleanup job) and clears their path', async () => {
    expect((await readdir(uploads)).length).toBeGreaterThan(0);
    const removed = await app.get(FileCleanupService).run(Date.now() + 1000);
    expect(removed).toBeGreaterThan(0);
    expect(await readdir(uploads)).toEqual([]);
    expect(
      await db.importJob.count({ where: { filePath: { not: null } } }),
    ).toBe(0);
  }, 60_000);
});
