import { BILLS_CHANGED } from '@hl/bills';
import { MessagingService } from '@hl/messaging/server';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { CONNECTIONS_CHANGED, CONNECTIONS_QUEUE } from '../shared/index.js';
import { DeliveryService, type DeliveryOptions } from './delivery.service.js';

export interface ConnectionsWorkerOptions extends DeliveryOptions {
  databaseUrl: string;
  /** How often the outbox is looked at; 0 = never. */
  intervalMs: number;
}
export const CONNECTIONS_WORKER_OPTIONS = Symbol('CONNECTIONS_WORKER_OPTIONS');

const SYNC_ALL_MS = 3_600_000;

/** Sends events as bills change, and again later what did not arrive. Does nothing without a key. */
@Injectable()
export class ConnectionsWorker
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly log = new Logger(ConnectionsWorker.name);
  private timer?: NodeJS.Timeout;
  private busy = false;
  private lastSyncAll = -Infinity;

  constructor(
    @Inject(MessagingService) private readonly messaging: MessagingService,
    @Inject(DeliveryService) private readonly delivery: DeliveryService,
    @Inject(CONNECTIONS_WORKER_OPTIONS)
    private readonly opts: ConnectionsWorkerOptions,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.delivery.enabled) return;
    await this.messaging.consume<{ householdId?: unknown }>(
      {
        name: CONNECTIONS_QUEUE,
        bindings: [BILLS_CHANGED, CONNECTIONS_CHANGED],
        maxAttempts: 3,
        backoffMs: 1000,
        prefetch: 1,
      },
      async (payload) => {
        if (typeof payload?.householdId !== 'string')
          throw new Error('Malformed message');
        const { householdId } = payload;
        if ((await this.delivery.syncBills({ householdId })) > 0)
          await this.delivery.deliverDue();
      },
    );
    if (this.opts.intervalMs <= 0) return;
    void this.tick();
    this.timer = setInterval(() => void this.tick(), this.opts.intervalMs);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** One at a time: a slow app must not pile them up. */
  private async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      if (Date.now() - this.lastSyncAll >= SYNC_ALL_MS) {
        await this.delivery.syncAll();
        this.lastSyncAll = Date.now();
      }
      await this.delivery.deliverDue();
    } catch (e) {
      this.log.warn(`delivering events failed: ${String(e)}`); // the next run catches up
    } finally {
      this.busy = false;
    }
  }
}
