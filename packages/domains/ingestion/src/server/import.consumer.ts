import { MessagingService } from '@hl/messaging/server';
import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import {
  IMPORT_PROCESS,
  IMPORT_QUEUE,
  type ImportProcessPayload,
} from '../shared/index.js';
import { ImportProcessor } from './import.processor.js';
import { WORKER_OPTIONS, type WorkerOptions } from './options.js';

/** Consumes `imports.process`: prefetch-limited, retry with backoff, then `imports.dlq`. */
@Injectable()
export class ImportConsumer implements OnApplicationBootstrap {
  constructor(
    @Inject(MessagingService) private readonly messaging: MessagingService,
    @Inject(ImportProcessor) private readonly processor: ImportProcessor,
    @Inject(WORKER_OPTIONS) private readonly opts: WorkerOptions,
  ) {}

  onApplicationBootstrap(): Promise<void> {
    return this.messaging.consume<ImportProcessPayload>(
      {
        name: IMPORT_QUEUE,
        bindings: [IMPORT_PROCESS],
        maxAttempts: this.opts.maxAttempts,
        backoffMs: this.opts.backoffMs,
        prefetch: this.opts.prefetch,
        onDead: (payload, error) => this.processor.markDead(payload, error),
      },
      async (payload) => {
        if (typeof payload?.importJobId !== 'string')
          throw new Error('Malformed imports.process message');
        await this.processor.process(payload.importJobId);
      },
    );
  }
}
