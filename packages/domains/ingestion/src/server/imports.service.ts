import { AccountsService } from '@hl/accounts/server';
import { LedgerService } from '@hl/ledger/server';
import { MessagingService } from '@hl/messaging/server';
import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import {
  IMPORT_PROCESS,
  IMPORT_QUEUE,
  type ImportProcessPayload,
} from '../shared/index.js';
import {
  ImportJobRepository,
  type ImportJobView,
} from './import-job.repository.js';
import { API_OPTIONS, type ApiOptions } from './options.js';
import { ParserRegistry } from './parsers/registry.js';
import {
  checkUpload,
  removeUpload,
  saveUpload,
  UploadError,
} from './upload-files.js';

const fail = (code: string) => new GraphQLError(code, { extensions: { code } });
export const LIST_LIMIT = 50;

export interface UploadInput {
  accountId?: string;
  source?: string;
  /** The client's file name: only its extension is looked at. */
  filename: string;
  data: Buffer;
}

@Injectable()
export class ImportsService {
  private readonly log = new Logger(ImportsService.name);

  constructor(
    @Inject(ImportJobRepository) private readonly jobs: ImportJobRepository,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(MessagingService) private readonly messaging: MessagingService,
    @Inject(ParserRegistry) private readonly registry: ParserRegistry,
    @Inject(API_OPTIONS) private readonly opts: ApiOptions,
  ) {}

  /** Validates, stores the file under a random name, creates the job and enqueues `imports.process`. */
  async upload(tenant: TenantContext, input: UploadInput): Promise<string> {
    const { accountId, source } = input;
    if (!accountId || accountId.length > 100) throw fail('INVALID_IMPORT');
    if (source !== undefined && source !== '' && !this.registry.has(source))
      throw fail('IMPORT_UNKNOWN_SOURCE');
    let ext: string;
    try {
      ext = checkUpload(input.filename, input.data);
    } catch (e) {
      if (e instanceof UploadError) throw fail(e.code);
      throw e;
    }
    await this.accounts.assertOwned(tenant, [accountId]);

    const filePath = await saveUpload(this.opts.uploadDir, ext, input.data);
    try {
      const job = await this.jobs.create(tenant.householdId, {
        accountId,
        source: source || null,
        filePath,
      });
      try {
        // The queue must exist before publishing, or the topic exchange drops the message.
        await this.messaging.declareQueue(IMPORT_QUEUE, [IMPORT_PROCESS]);
        await this.messaging.publish<ImportProcessPayload>(IMPORT_PROCESS, {
          importJobId: job.id,
        });
      } catch (e) {
        this.log.error(`could not enqueue import ${job.id}: ${String(e)}`);
        await this.jobs.fail(job.id, 'IMPORT_QUEUE_UNAVAILABLE');
        throw fail('IMPORT_QUEUE_UNAVAILABLE');
      }
      return job.id;
    } catch (e) {
      // The job (if any) is `failed` and no worker will read the file.
      await removeUpload(this.opts.uploadDir, filePath).catch(() => undefined);
      throw e;
    }
  }

  list(tenant: TenantContext): Promise<ImportJobView[]> {
    return this.jobs.list(tenant.householdId, LIST_LIMIT);
  }

  async get(tenant: TenantContext, id: string): Promise<ImportJobView> {
    const job = await this.jobs.get(tenant.householdId, id);
    if (!job) throw fail('IMPORT_NOT_FOUND');
    return job;
  }

  /** Deletes only the transactions this job inserted (rows it skipped as duplicates stay with their own job). */
  async rollback(tenant: TenantContext, id: string): Promise<ImportJobView> {
    const job = await this.get(tenant, id);
    if (
      (job.status !== 'completed' && job.status !== 'failed') ||
      job.rolledBackAt
    )
      throw fail('IMPORT_NOT_ROLLBACKABLE');
    // One transaction: the rows go and the job is marked together, or neither happens.
    await this.jobs.transaction(async () => {
      await this.ledger.deleteByImportJob(tenant, id);
      await this.jobs.markRolledBack(tenant.householdId, id);
    });
    return this.get(tenant, id);
  }
}
