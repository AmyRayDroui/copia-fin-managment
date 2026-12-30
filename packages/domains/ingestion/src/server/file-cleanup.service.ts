import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ImportJobRepository } from './import-job.repository.js';
import { WORKER_OPTIONS, type WorkerOptions } from './options.js';
import { removeUpload, uploadsBefore } from './upload-files.js';

/** An upload is saved just before its job is; this is ample time for that. */
const ORPHAN_AFTER_MS = 60 * 60_000;

/**
 * Deletes uploaded files once their job finished more than `fileRetentionMs` ago, and files whose
 * job is gone (its household was deleted).
 */
@Injectable()
export class FileCleanupService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(FileCleanupService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(ImportJobRepository) private readonly jobs: ImportJobRepository,
    @Inject(WORKER_OPTIONS) private readonly opts: WorkerOptions,
  ) {}

  onModuleInit() {
    if (this.opts.cleanupIntervalMs <= 0) return;
    this.timer = setInterval(() => {
      this.run().catch((e: unknown) =>
        this.log.warn(`file cleanup failed: ${String(e)}`),
      );
    }, this.opts.cleanupIntervalMs);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Returns how many files were removed. */
  async run(now = Date.now()): Promise<number> {
    const stale = await this.jobs.staleFiles(
      new Date(now - this.opts.fileRetentionMs),
    );
    for (const { id, filePath } of stale) {
      await removeUpload(this.opts.uploadDir, filePath);
      await this.jobs.clearFile(id);
    }
    const old = await uploadsBefore(this.opts.uploadDir, now - ORPHAN_AFTER_MS);
    const known = new Set(old.length ? await this.jobs.knownFiles(old) : []);
    const orphans = old.filter((name) => !known.has(name));
    for (const name of orphans) await removeUpload(this.opts.uploadDir, name);
    return stale.length + orphans.length;
  }
}
