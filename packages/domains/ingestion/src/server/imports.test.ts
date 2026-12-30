import 'reflect-metadata';
import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { AccountsService } from '@hl/accounts/server';
import { LedgerService } from '@hl/ledger/server';
import { MessagingService } from '@hl/messaging/server';
import { assertTenantIsolation } from '@hl/tenancy/server';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import { Test } from '@nestjs/testing';
import { GraphQLError, printSchema } from 'graphql';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { FileCleanupService } from './file-cleanup.service.js';
import { ImportJobRepository } from './import-job.repository.js';
import {
  ImportsController,
  ImportsExceptionFilter,
  UPLOADS_PER_MINUTE,
} from './imports.controller.js';
import { ImportsResolver, toObject } from './imports.resolver.js';
import { ImportsService } from './imports.service.js';
import {
  IngestionApiModule,
  IngestionWorkerModule,
} from './ingestion.module.js';
import { API_OPTIONS, WORKER_OPTIONS, type WorkerOptions } from './options.js';
import { ParserRegistry } from './parsers/registry.js';
import { MemoryJobs, xlsxBuffer, FAKE_ROWS } from './testing.js';

const A = { householdId: 'hh-a' };
const B = { householdId: 'hh-b' };
const code = (c: string) => ({ extensions: { code: c } });

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'hl-imports-'));
});
afterAll(() => rm(dir, { recursive: true, force: true }));
const files = () => readdir(dir);

function parts(over: { publish?: () => Promise<void> } = {}) {
  const jobs = new MemoryJobs();
  const messaging = {
    declareQueue: vi.fn(async () => {}),
    publish: vi.fn(over.publish ?? (async () => {})),
  };
  const ledger = { deleteByImportJob: vi.fn(async () => 2) };
  const accounts = {
    assertOwned: vi.fn(async (t: { householdId: string }, ids: string[]) => {
      if (t.householdId !== 'hh-a' || ids[0] !== 'acc-a')
        throw new GraphQLError('x', {
          extensions: { code: 'ACCOUNT_NOT_FOUND' },
        });
    }),
  };
  const service = new ImportsService(
    jobs,
    accounts as unknown as AccountsService,
    ledger as unknown as LedgerService,
    messaging as unknown as MessagingService,
    new ParserRegistry(),
    { databaseUrl: 'x', uploadDir: dir, authenticate: async () => A },
  );
  return { jobs, messaging, ledger, accounts, service };
}
const csv = Buffer.from('Date,Description,Amount\n05/03/2026,Cafe,-1\n');

describe('ImportsService.upload', () => {
  beforeEach(async () => {
    for (const f of await files()) await rm(join(dir, f));
  });

  it('stores the file under a random name, creates the job and enqueues imports.process', async () => {
    const { service, jobs, messaging } = parts();
    const id = await service.upload(A, {
      accountId: 'acc-a',
      source: 'generic',
      filename: '../../evil name.CSV',
      data: csv,
    });
    expect(jobs.jobs[0]).toMatchObject({
      id,
      householdId: 'hh-a',
      accountId: 'acc-a',
      source: 'generic',
      status: 'queued',
    });
    expect(jobs.jobs[0]!.filePath).toMatch(/^[0-9a-f-]{36}\.csv$/);
    expect(await files()).toEqual([jobs.jobs[0]!.filePath]);
    expect(messaging.declareQueue).toHaveBeenCalledWith('imports', [
      'imports.process',
    ]);
    expect(messaging.publish).toHaveBeenCalledWith('imports.process', {
      importJobId: id,
    });
  });

  it('treats an empty source as auto-detect', async () => {
    const { service, jobs } = parts();
    await service.upload(A, {
      accountId: 'acc-a',
      source: '',
      filename: 'a.csv',
      data: csv,
    });
    expect(jobs.jobs[0]!.source).toBeNull();
  });

  it('validates input before touching the disk', async () => {
    const { service, jobs } = parts();
    const up = (o: object) =>
      service.upload(A, {
        filename: 'a.csv',
        data: csv,
        accountId: 'acc-a',
        ...o,
      });
    await expect(up({ accountId: undefined })).rejects.toMatchObject(
      code('INVALID_IMPORT'),
    );
    await expect(up({ accountId: 'x'.repeat(101) })).rejects.toMatchObject(
      code('INVALID_IMPORT'),
    );
    await expect(up({ source: 'nope' })).rejects.toMatchObject(
      code('IMPORT_UNKNOWN_SOURCE'),
    );
    await expect(up({ filename: 'a.exe' })).rejects.toMatchObject(
      code('IMPORT_FILE_TYPE'),
    );
    await expect(up({ filename: 'a.xlsx' })).rejects.toMatchObject(
      code('IMPORT_FILE_TYPE'),
    );
    await expect(up({ accountId: 'acc-b' })).rejects.toMatchObject(
      code('ACCOUNT_NOT_FOUND'),
    );
    expect(jobs.jobs).toHaveLength(0);
    expect(await files()).toEqual([]);
  });

  it('never accepts an account of another household', async () => {
    const { service } = parts();
    await expect(
      service.upload(B, { accountId: 'acc-a', filename: 'a.csv', data: csv }),
    ).rejects.toMatchObject(code('ACCOUNT_NOT_FOUND'));
  });

  it('fails the job and removes the file when the broker is unavailable', async () => {
    const { service, jobs } = parts({
      publish: async () => {
        throw new Error('down');
      },
    });
    await expect(
      service.upload(A, { accountId: 'acc-a', filename: 'a.csv', data: csv }),
    ).rejects.toMatchObject(code('IMPORT_QUEUE_UNAVAILABLE'));
    expect(jobs.jobs[0]).toMatchObject({
      status: 'failed',
      error: 'IMPORT_QUEUE_UNAVAILABLE',
    });
    expect(await files()).toEqual([]);
  });

  it('removes the file when the job cannot be created, and rethrows non-upload errors', async () => {
    const { service, jobs } = parts();
    jobs.create = async () => {
      throw new Error('db down');
    };
    await expect(
      service.upload(A, { accountId: 'acc-a', filename: 'a.csv', data: csv }),
    ).rejects.toThrow('db down');
    expect(await files()).toEqual([]);
    const bad = {
      get length() {
        throw new TypeError('boom');
      },
    } as unknown as Buffer;
    await expect(
      service.upload(A, { accountId: 'acc-a', filename: 'a.csv', data: bad }),
    ).rejects.toThrow('boom');
  });
});

describe('ImportsService reads and rollback', () => {
  it("lists/gets only the tenant's jobs (kernel isolation harness)", async () => {
    const { service, jobs } = parts();
    await assertTenantIsolation({
      tenants: [A, B],
      seed: async (t) =>
        void (await jobs.create(t.householdId, {
          accountId: 'x',
          source: null,
          filePath: 'f',
        })),
      list: async (t) =>
        (await service.list(t)).map(() => ({ householdId: t.householdId })),
    });
    const [b] = await service.list(B);
    await expect(service.get(A, b!.id)).rejects.toMatchObject(
      code('IMPORT_NOT_FOUND'),
    );
    await expect(service.rollback(A, b!.id)).rejects.toMatchObject(
      code('IMPORT_NOT_FOUND'),
    );
  });

  it('rolls back a finished job once, via the ledger (own household only)', async () => {
    const { service, jobs, ledger } = parts();
    const j = await jobs.create('hh-a', {
      accountId: 'a',
      source: null,
      filePath: 'f',
    });
    await expect(service.rollback(A, j.id)).rejects.toMatchObject(
      code('IMPORT_NOT_ROLLBACKABLE'),
    ); // queued
    jobs.jobs[0]!.status = 'completed';
    const done = await service.rollback(A, j.id);
    expect(ledger.deleteByImportJob).toHaveBeenCalledWith(A, j.id);
    expect(done.rolledBackAt).toBeInstanceOf(Date);
    await expect(service.rollback(A, j.id)).rejects.toMatchObject(
      code('IMPORT_NOT_ROLLBACKABLE'),
    );
  });
});

describe('ImportsResolver', () => {
  it('exposes the SPEC §7 ingestion operations with no householdId anywhere', async () => {
    const app = await NestFactory.createApplicationContext(
      GraphQLSchemaBuilderModule,
      { logger: false },
    );
    const sdl = printSchema(
      await app.get(GraphQLSchemaFactory).create([ImportsResolver]),
    );
    await app.close();
    for (const op of [
      'importJobs: [ImportJob!]!',
      'importJob(id: ID!): ImportJob!',
      'rollbackImport(id: ID!): ImportJob!',
    ])
      expect(sdl).toContain(op);
    expect(sdl.toLowerCase()).not.toContain('householdid');
  });

  it('maps views to GraphQL objects with the tenant from context', async () => {
    const { service, jobs } = parts();
    const j = await jobs.create('hh-a', {
      accountId: 'a',
      source: null,
      filePath: 'f',
    });
    Object.assign(jobs.jobs[0]!, {
      status: 'completed',
      startedAt: new Date(0),
      finishedAt: new Date(1000),
    });
    const r = new ImportsResolver(service);
    expect((await r.importJobs(A))[0]).toMatchObject({
      id: j.id,
      status: 'completed',
      rolledBack: false,
      startedAt: '1970-01-01T00:00:00.000Z',
    });
    expect(await r.importJob(A, j.id)).toMatchObject({ id: j.id });
    expect((await r.rollbackImport(A, j.id)).rolledBack).toBe(true);
    expect(
      toObject({ ...jobs.jobs[0]!, startedAt: null, finishedAt: null })
        .finishedAt,
    ).toBeNull();
  });
});

describe('FileCleanupService', () => {
  const opts = (over: Partial<WorkerOptions> = {}): WorkerOptions => ({
    databaseUrl: 'x',
    uploadDir: dir,
    maxAttempts: 3,
    backoffMs: 1,
    prefetch: 1,
    fileRetentionMs: 1000,
    cleanupIntervalMs: 0,
    ...over,
  });

  it('deletes files of jobs finished before the retention window, keeps the rest', async () => {
    const jobs = new MemoryJobs();
    const old = await jobs.create('hh-a', {
      accountId: 'a',
      source: null,
      filePath: '44444444-4444-4444-8444-444444444444.csv',
    });
    const fresh = await jobs.create('hh-a', {
      accountId: 'a',
      source: null,
      filePath: '55555555-5555-4555-8555-555555555555.csv',
    });
    const open = await jobs.create('hh-a', {
      accountId: 'a',
      source: null,
      filePath: '66666666-6666-4666-8666-666666666666.csv',
    });
    for (const j of [old, fresh, open])
      await writeFile(join(dir, j.filePath!), 'x');
    await utimes(join(dir, old.filePath!), 0, 0);
    jobs.jobs[0]!.finishedAt = new Date(10_000);
    jobs.jobs[1]!.finishedAt = new Date(99_500);
    const oldFile = old.filePath!;
    const svc = new FileCleanupService(jobs, opts());
    expect(await svc.run(100_000)).toBe(1);
    expect(jobs.jobs[0]!.filePath).toBeNull();
    expect(await files()).not.toContain(oldFile);
    expect(await files()).toContain(fresh.filePath!);
    expect(await files()).toContain(open.filePath!);
    expect(await svc.run(100_000)).toBe(0);
  });

  it('deletes files whose job is gone, once they are surely not just being uploaded', async () => {
    const own = await mkdtemp(join(tmpdir(), 'hl-orphans-'));
    try {
      const jobs = new MemoryJobs();
      const name = (n: number) =>
        `${String(n).repeat(8)}-0000-4000-8000-000000000000.csv`;
      await jobs.create('hh-a', {
        accountId: 'a',
        source: null,
        filePath: name(1),
      });
      const now = Date.now();
      for (const [file, hoursAgo] of [
        [name(1), 5], // still known
        [name(2), 5],
        [name(3), 0], // its job may be about to be created
        ['notes.txt', 5], // not ours
      ] as const) {
        await writeFile(join(own, file), 'x');
        const at = (now - hoursAgo * 3_600_000) / 1000;
        await utimes(join(own, file), at, at);
      }
      const svc = new FileCleanupService(jobs, opts({ uploadDir: own }));
      expect(await svc.run(now)).toBe(1);
      expect((await readdir(own)).sort()).toEqual(
        [name(1), name(3), 'notes.txt'].sort(),
      );
      const missing = opts({ uploadDir: join(own, 'none') });
      expect(await new FileCleanupService(jobs, missing).run(now)).toBe(0);
    } finally {
      await rm(own, { recursive: true, force: true });
    }
  });

  it('runs on a timer, survives errors, and stops on destroy; interval 0 disables it', async () => {
    vi.useFakeTimers();
    try {
      const jobs = new MemoryJobs();
      const spy = vi
        .spyOn(jobs, 'staleFiles')
        .mockRejectedValueOnce(new Error('db'))
        .mockResolvedValue([]);
      const svc = new FileCleanupService(
        jobs,
        opts({ cleanupIntervalMs: 1000 }),
      );
      svc.onModuleInit();
      await vi.advanceTimersByTimeAsync(2500);
      expect(spy).toHaveBeenCalledTimes(2);
      svc.onModuleDestroy();
      await vi.advanceTimersByTimeAsync(5000);
      expect(spy).toHaveBeenCalledTimes(2);
      const off = new FileCleanupService(jobs, opts());
      off.onModuleInit();
      await vi.advanceTimersByTimeAsync(5000);
      expect(spy).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('modules', () => {
  const reg = {
    useFactory: () => ({ databaseUrl: 'postgresql://x' }) as never,
  };
  it('register the API and worker providers', () => {
    const api = IngestionApiModule.registerAsync(reg);
    expect(api.controllers).toContain(ImportsController);
    expect(api.exports).toContain(ImportsService);
    const worker = IngestionWorkerModule.registerAsync(reg);
    expect(worker.providers).toContain(FileCleanupService);
    expect(API_OPTIONS).not.toBe(WORKER_OPTIONS);
  });
});

// The real controller stack (guard, multer, filter) over HTTP with in-memory collaborators.
describe('POST /imports', () => {
  let app: INestApplication;
  let host: string;
  let jobs: MemoryJobs;
  let messaging: {
    declareQueue: ReturnType<typeof vi.fn>;
    publish: ReturnType<typeof vi.fn>;
  };
  const tokens: Record<string, { householdId: string }> = {
    'tok-a': A,
    'tok-b': B,
  };

  beforeAll(async () => {
    const p = parts();
    jobs = p.jobs;
    messaging = p.messaging;
    const moduleRef = await Test.createTestingModule({
      controllers: [ImportsController],
      providers: [
        { provide: ImportsService, useValue: p.service },
        {
          provide: API_OPTIONS,
          useValue: {
            databaseUrl: 'x',
            uploadDir: dir,
            authenticate: async (h?: string) => {
              const t = tokens[h?.replace('Bearer ', '') ?? ''];
              if (!t)
                throw new GraphQLError('Unauthenticated', {
                  extensions: { code: 'UNAUTHENTICATED' },
                });
              return t;
            },
          },
        },
        ImportsExceptionFilter,
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    host = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });
  afterAll(() => app.close());

  const post = (token: string | undefined, form: FormData) =>
    fetch(`${host}/imports`, {
      method: 'POST',
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: form,
    });
  const form = (
    name = 'a.csv',
    content: BlobPart | Buffer = csv,
    fields: Record<string, string> = { accountId: 'acc-a' },
  ) => {
    const f = new FormData();
    f.set('file', new Blob([content as BlobPart]), name);
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };

  it('401s without or with a bad token', async () => {
    expect(await (await post(undefined, form())).json()).toEqual({
      code: 'UNAUTHENTICATED',
    });
    const res = await post('nope', form());
    expect(res.status).toBe(401);
  });

  it('creates a job from the tenant of the token (a householdId field is ignored) and returns 201 {id}', async () => {
    const res = await post(
      'tok-a',
      form('a.csv', csv, { accountId: 'acc-a', householdId: 'hh-b' }),
    );
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    expect(jobs.jobs.find((j) => j.id === id)).toMatchObject({
      householdId: 'hh-a',
    });
    expect(messaging.publish).toHaveBeenCalledWith('imports.process', {
      importJobId: id,
    });
  });

  it('maps errors to statuses with a code body', async () => {
    const call = async (f: FormData, token = 'tok-a') => {
      const res = await post(token, f);
      return [res.status, await res.json()];
    };
    expect(await call(form('a.exe'))).toEqual([
      415,
      { code: 'IMPORT_FILE_TYPE' },
    ]);
    expect(await call(form('a.csv', csv, {}))).toEqual([
      400,
      { code: 'INVALID_IMPORT' },
    ]);
    expect(
      await call(form('a.csv', csv, { accountId: 'acc-a', source: 'zzz' })),
    ).toEqual([400, { code: 'IMPORT_UNKNOWN_SOURCE' }]);
    expect(await call(form(), 'tok-b')).toEqual([
      404,
      { code: 'ACCOUNT_NOT_FOUND' },
    ]);
    const noFile = new FormData();
    noFile.set('accountId', 'acc-a');
    expect(await call(noFile)).toEqual([400, { code: 'IMPORT_FILE_REQUIRED' }]);
    expect(
      await call(form('big.csv', Buffer.alloc(10 * 1024 * 1024 + 1, 97))),
    ).toEqual([413, { code: 'IMPORT_FILE_TOO_LARGE' }]);
  });

  it('accepts an xlsx and rejects a disguised file', async () => {
    const ok = await post('tok-a', form('s.xlsx', await xlsxBuffer(FAKE_ROWS)));
    expect(ok.status).toBe(201);
    const fake = await post('tok-a', form('s.xlsx', 'plain text'));
    expect(fake.status).toBe(415);
  });

  it('rejects a non-multipart body as INVALID_IMPORT', async () => {
    const res = await fetch(`${host}/imports`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer tok-a',
        'content-type': 'multipart/form-data',
      },
      body: 'x',
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ code: 'INVALID_IMPORT' });
  });

  it('rate limits per household', async () => {
    let limited = 0;
    for (let i = 0; i < UPLOADS_PER_MINUTE + 2; i++)
      if (
        (await post('tok-b', form('a.csv', csv, { accountId: 'x' }))).status ===
        429
      )
        limited++;
    expect(limited).toBeGreaterThanOrEqual(1);
    const res = await post('tok-b', form());
    expect(await res.json()).toEqual({ code: 'IMPORT_RATE_LIMITED' });
  });
});

describe('ImportJobRepository', () => {
  it('is the DI token for persistence', () => {
    expect(typeof ImportJobRepository).toBe('function');
  });
});
