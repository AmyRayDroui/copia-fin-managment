import { TRANSACTIONS_CHANGED } from '@hl/ledger';
import { MessagingService } from '@hl/messaging/server';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { BILLS_QUEUE } from '../shared/index.js';
import { BillsService } from './bills.service.js';

export interface BillsWorkerOptions {
  databaseUrl: string;
  /** How often occurrences are extended; 0 = never. */
  scheduleIntervalMs: number;
}
export const BILLS_WORKER_OPTIONS = Symbol('BILLS_WORKER_OPTIONS');

/** Matches payments as the ledger changes, and keeps every bill planned ahead. */
@Injectable()
export class BillsWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(BillsWorker.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(MessagingService) private readonly messaging: MessagingService,
    @Inject(BillsService) private readonly bills: BillsService,
    @Inject(BILLS_WORKER_OPTIONS) private readonly opts: BillsWorkerOptions,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.messaging.consume<{ householdId?: unknown }>(
      {
        name: BILLS_QUEUE,
        bindings: [TRANSACTIONS_CHANGED],
        maxAttempts: 3,
        backoffMs: 1000,
        prefetch: 1,
      },
      async (payload) => {
        if (typeof payload?.householdId !== 'string')
          throw new Error(`Malformed ${TRANSACTIONS_CHANGED} message`);
        await this.bills.onLedgerChanged({ householdId: payload.householdId });
      },
    );
    if (this.opts.scheduleIntervalMs <= 0) return;
    void this.plan();
    this.timer = setInterval(
      () => void this.plan(),
      this.opts.scheduleIntervalMs,
    );
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async plan(): Promise<void> {
    try {
      const added = await this.bills.extendAll();
      if (added > 0) this.log.log(`planned ${added} bill occurrences`);
    } catch (e) {
      this.log.warn(`planning bills failed: ${String(e)}`); // the next run catches up
    }
  }
}
