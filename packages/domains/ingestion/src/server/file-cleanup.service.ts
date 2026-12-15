import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ImportJobRepository } from './import-job.repository.js';
import { WORKER_OPTIONS, type WorkerOptions } from './options.js';
import { removeUpload } from './upload-files.js';

/** Deletes uploaded files once their job finished more than `fileRetentionMs` ago. */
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
    return stale.length;
  }
}
