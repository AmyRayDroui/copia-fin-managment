import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { AccountsService } from '@hl/accounts/server';
import { applyRule, CategorizationService } from '@hl/categorization/server';
import { LedgerService } from '@hl/ledger/server';
import { MessagingService } from '@hl/messaging/server';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  BATCH_SIZE,
  IMPORT_COMPLETED,
  IMPORT_FAILED,
  IMPORT_PROGRESS,
  IMPORT_STARTED,
  MAX_ERROR_REPORT,
  type ImportCounts,
  type ImportProcessPayload,
} from '../shared/index.js';
import { ImportJobRepository } from './import-job.repository.js';
import { WORKER_OPTIONS, type WorkerOptions } from './options.js';
import { ParserRegistry } from './parsers/registry.js';
import { dedupeKeys, normalize } from './pipeline.js';
import { uploadPath } from './upload-files.js';
import { loadWorkbook } from './workbook.js';

export const IMPORT_PROCESSING_FAILED = 'IMPORT_PROCESSING_FAILED';

/** parse -> normalize -> categorize -> dedupe key -> batch insert via ledger (SPEC §8). */
@Injectable()
export class ImportProcessor {
  private readonly log = new Logger(ImportProcessor.name);

  constructor(
    @Inject(ImportJobRepository) private readonly jobs: ImportJobRepository,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(CategorizationService)
    private readonly categorization: CategorizationService,
    @Inject(MessagingService) private readonly messaging: MessagingService,
    @Inject(ParserRegistry) private readonly registry: ParserRegistry,
    @Inject(WORKER_OPTIONS) private readonly opts: WorkerOptions,
  ) {}

  /** A failed publish must not fail an import that already wrote its rows. */
  private async emit(
    key: string,
    householdId: string,
    importJobId: string,
    extra: object,
  ) {
    try {
      await this.messaging.publish(key, { householdId, importJobId, ...extra });
    } catch (e) {
      this.log.warn(`could not publish ${key}: ${String(e)}`);
    }
  }

  /** Throws on unexpected errors: the queue retries with backoff, then dead-letters (and `markDead` runs). */
  async process(importJobId: string): Promise<void> {
    const job = await this.jobs.findById(importJobId);
    if (!job) {
      this.log.warn(`import ${importJobId} does not exist; dropping message`);
      return;
    }
    if (job.status === 'completed' || job.status === 'failed') return; // redelivery
    const tenant = { householdId: job.householdId };
    await this.jobs.markProcessing(job.id);
    await this.emit(IMPORT_STARTED, job.householdId, job.id, {});

    const account = (await this.accounts.list(tenant)).find(
      (a) => a.id === job.accountId,
    );
    if (!account || !job.filePath)
      throw new Error('Import has no account or no file');
    const data = await readFile(uploadPath(this.opts.uploadDir, job.filePath));
    const wb = await loadWorkbook(data, extname(job.filePath));
    const source =
      job.source ??
      (account.importSource && this.registry.has(account.importSource)
        ? account.importSource
        : null);
    const parsed = this.registry.select(wb, source).parse(wb);
    const { rows, errors: normErrors } = normalize(parsed.rows);
    const errors = [...parsed.errors, ...normErrors].sort(
      (a, b) => a.row - b.row,
    );

    const rules = await this.categorization.activeRules(tenant);
    const keys = dedupeKeys(account.id, rows);
    const counts: ImportCounts = {
      total: rows.length + errors.length,
      inserted: 0,
      duplicates: 0,
      failed: errors.length,
    };
    await this.jobs.start(job.id, counts.total, counts.failed);

    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const batch = rows.slice(i, i + BATCH_SIZE).map((r, j) => ({
        accountId: account.id,
        date: r.date,
        amount: r.amount,
        currency: account.currency,
        description: r.description,
        ...applyRule({ ...r, accountId: account.id }, rules),
        importJobId: job.id,
        dedupeKey: keys[i + j]!,
      }));
      const inserted = await this.ledger.insertMany(tenant, batch);
      const duplicates = batch.length - inserted;
      counts.inserted += inserted;
      counts.duplicates += duplicates;
      await this.jobs.addCounts(job.id, { inserted, duplicates });
      await this.emit(IMPORT_PROGRESS, job.householdId, job.id, counts);
    }

    // An earlier attempt may have inserted some rows already (they count as duplicates now), so
    // take the final counts from the ledger itself.
    const stored = await this.ledger.countByImportJob(tenant, job.id);
    counts.inserted = stored;
    counts.duplicates = rows.length - stored;
    await this.jobs.setCounts(job.id, counts);
    await this.jobs.complete(job.id, errors.slice(0, MAX_ERROR_REPORT));
    await this.emit(IMPORT_COMPLETED, job.householdId, job.id, counts);
  }

  /** Called once the queue gives up on a message (retries exhausted): the job becomes `failed`. */
  async markDead(
    payload: Partial<ImportProcessPayload> | undefined,
    error: unknown,
  ): Promise<void> {
    this.log.error(
      `import ${String(payload?.importJobId)} dead-lettered: ${String(error)}`,
    );
    if (typeof payload?.importJobId !== 'string') return;
    const job = await this.jobs.findById(payload.importJobId);
    if (!job || !(await this.jobs.fail(job.id, IMPORT_PROCESSING_FAILED)))
      return;
    await this.emit(IMPORT_FAILED, job.householdId, job.id, {
      error: IMPORT_PROCESSING_FAILED,
    });
  }
}
