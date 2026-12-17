import {
  Global,
  Inject,
  Injectable,
  Module,
  type DynamicModule,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  connect,
  type Channel,
  type ChannelModel,
  type ConsumeMessage,
} from 'amqplib';

export const EVENTS_EXCHANGE = 'events';
export const DLX = 'dlx';
export const MESSAGING_URL = Symbol('MESSAGING_URL');

export interface WorkQueueOptions<T = unknown> {
  name: string;
  /** Routing-key patterns on the `events` exchange. */
  bindings: string[];
  /** Total delivery attempts before the message goes to the DLQ. */
  maxAttempts: number;
  /** Fixed delay before each retry. */
  backoffMs: number;
  /** Max unacked messages in flight for this consumer (channel-wide `basic.qos`). */
  prefetch?: number;
  /** Called once with the payload when the message is about to be dead-lettered (errors are swallowed). */
  onDead?: (payload: T, error: unknown) => Promise<void> | void;
}

@Injectable()
export class MessagingService implements OnModuleDestroy {
  private conn?: ChannelModel;
  private channel?: Channel;
  private ready?: Promise<Channel>;

  constructor(@Inject(MESSAGING_URL) private readonly url: string) {}

  // Cache the in-flight promise so concurrent first calls share one connection.
  private ch(): Promise<Channel> {
    this.ready ??= this.open().catch((err: unknown) => {
      this.ready = undefined; // allow a retry after a failed connect
      throw err;
    });
    return this.ready;
  }

  private async open(): Promise<Channel> {
    this.conn = await connect(this.url);
    const channel = await this.conn.createChannel();
    await channel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });
    await channel.assertExchange(DLX, 'direct', { durable: true });
    this.channel = channel;
    return channel;
  }

  /**
   * Readiness probe: connects if needed, then makes a round trip on the channel. Rejects when the
   * broker is unreachable or the connection died (and forgets the dead connection so the next call
   * reconnects).
   */
  async ping(): Promise<void> {
    try {
      await (await this.ch()).checkExchange(EVENTS_EXCHANGE);
    } catch (err) {
      this.ready = undefined;
      throw err;
    }
  }

  async publish<T>(routingKey: string, payload: T): Promise<void> {
    const ch = await this.ch();
    ch.publish(
      EVENTS_EXCHANGE,
      routingKey,
      Buffer.from(JSON.stringify(payload)),
      {
        persistent: true,
        contentType: 'application/json',
      },
    );
  }

  /**
   * Durable work queue + its DLQ, bound to `events`. Idempotent; lets a publisher make sure
   * messages are not dropped (unrouted) before any consumer has started.
   */
  async declareQueue(name: string, bindings: string[]): Promise<void> {
    const ch = await this.ch();
    await ch.assertQueue(`${name}.dlq`, { durable: true });
    await ch.bindQueue(`${name}.dlq`, DLX, name);
    await ch.assertQueue(name, {
      durable: true,
      deadLetterExchange: DLX,
      deadLetterRoutingKey: name,
    });
    for (const key of bindings) await ch.bindQueue(name, EVENTS_EXCHANGE, key);
  }

  /**
   * Durable work queue bound to `events`. A failing handler is retried (after
   * `backoffMs`) up to `maxAttempts` times, then the message is dead-lettered to `<name>.dlq`.
   */
  async consume<T>(
    opts: WorkQueueOptions<T>,
    handler: (payload: T) => Promise<void>,
  ): Promise<void> {
    const ch = await this.ch();
    const { name } = opts;
    await this.declareQueue(name, opts.bindings);
    await ch.assertQueue(`${name}.retry`, {
      durable: true,
      messageTtl: opts.backoffMs,
      deadLetterExchange: '',
      deadLetterRoutingKey: name,
    });
    if (opts.prefetch) await ch.prefetch(opts.prefetch);

    await ch.consume(name, async (msg: ConsumeMessage | null) => {
      if (!msg) return;
      const attempt = Number(msg.properties.headers?.['x-attempt'] ?? 1);
      try {
        await handler(JSON.parse(msg.content.toString()) as T);
        ch.ack(msg);
      } catch (err) {
        if (attempt >= opts.maxAttempts) {
          try {
            await opts.onDead?.(JSON.parse(msg.content.toString()) as T, err);
          } catch {
            // best effort: the message is dead-lettered either way
          }
          ch.nack(msg, false, false); // -> DLX -> DLQ
        } else {
          ch.sendToQueue(`${name}.retry`, msg.content, {
            persistent: true,
            headers: { 'x-attempt': attempt + 1 },
          });
          ch.ack(msg);
        }
      }
    });
  }

  /** Per-instance exclusive, auto-delete queue bound to `events` (fan-out to every instance). */
  async subscribe<T>(
    bindings: string[],
    handler: (payload: T, routingKey: string) => void,
  ): Promise<void> {
    const ch = await this.ch();
    const { queue } = await ch.assertQueue('', {
      exclusive: true,
      autoDelete: true,
    });
    for (const key of bindings) await ch.bindQueue(queue, EVENTS_EXCHANGE, key);
    await ch.consume(
      queue,
      (msg) => {
        if (msg)
          handler(
            JSON.parse(msg.content.toString()) as T,
            msg.fields.routingKey,
          );
      },
      { noAck: true },
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.conn?.close();
  }
}

@Global()
@Module({})
export class MessagingModule {
  static forRoot(options: { url: string }): DynamicModule {
    return {
      module: MessagingModule,
      providers: [
        { provide: MESSAGING_URL, useValue: options.url },
        MessagingService,
      ],
      exports: [MessagingService],
    };
  }
}
