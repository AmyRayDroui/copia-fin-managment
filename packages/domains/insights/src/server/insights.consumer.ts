import { TRANSACTIONS_CHANGED } from '@hl/ledger';
import { MessagingService } from '@hl/messaging/server';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { SUMMARY_CHANGED, SUMMARY_QUEUE } from '../shared/index.js';

const RETRY_MS = 5000;

/**
 * `ledger.transactions.changed` -> `insights.summary.changed` (a signal: clients refetch `monthSummary`;
 * the ledger event carries no dates, so affected months are not derivable cheaply).
 * Starts in the background and retries, so the API boots without RabbitMQ.
 */
@Injectable()
export class InsightsConsumer
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly log = new Logger(InsightsConsumer.name);
  private timer?: NodeJS.Timeout;
  private stopped = false;

  constructor(
    @Inject(MessagingService) private readonly messaging: MessagingService,
  ) {}

  onApplicationBootstrap(): void {
    void this.start();
  }

  onModuleDestroy(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private async start(): Promise<void> {
    try {
      await this.messaging.consume<{ householdId?: unknown }>(
        {
          name: SUMMARY_QUEUE,
          bindings: [TRANSACTIONS_CHANGED],
          maxAttempts: 3,
          backoffMs: 1000,
        },
        async (payload) => {
          if (typeof payload?.householdId !== 'string')
            throw new Error('Malformed ledger.transactions.changed message');
          await this.messaging.publish(SUMMARY_CHANGED, {
            householdId: payload.householdId,
          });
        },
      );
    } catch (e) {
      if (this.stopped) return;
      this.log.warn(`could not start ${SUMMARY_QUEUE} consumer: ${String(e)}`);
      this.timer = setTimeout(() => void this.start(), RETRY_MS);
      this.timer.unref();
    }
  }
}
