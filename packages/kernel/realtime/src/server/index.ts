import { MessagingService } from '@hl/messaging/server';
import type { TenantContext } from '@hl/tenancy';
import { Global, Inject, Injectable, Module } from '@nestjs/common';
import { PubSub, withFilter } from 'graphql-subscriptions';
import type { ServerOptions } from 'graphql-ws';

/** Events relayed to clients must carry the tenant they belong to. */
export interface TenantEvent {
  householdId: string;
}

/** What subscribers receive: the broker payload plus the routing key it arrived on. */
export type RelayedEvent<T extends TenantEvent = TenantEvent> = T & {
  event: string;
};

@Injectable()
export class RealtimeService {
  private readonly pubsub = new PubSub();
  private bridge?: Promise<void>;

  constructor(
    @Inject(MessagingService) private readonly messaging: MessagingService,
  ) {}

  /**
   * Per-instance exclusive queue on `events` -> in-process PubSub. Started by the first subscriber
   * (not at boot), so the API starts without RabbitMQ; a failed start is retried by the next one.
   */
  private startBridge(): Promise<void> {
    this.bridge ??= this.messaging
      .subscribe<TenantEvent>(['#'], (event, routingKey) => {
        void this.pubsub.publish(routingKey, { ...event, event: routingKey });
      })
      .catch((err: unknown) => {
        this.bridge = undefined;
        throw err;
      });
    return this.bridge;
  }

  /** Subscription resolver helper: only events of the caller's tenant are delivered. */
  async subscribe<T extends TenantEvent>(
    tenant: TenantContext,
    routingKey: string | string[],
  ): Promise<AsyncIterableIterator<RelayedEvent<T>>> {
    await this.startBridge();
    return (await withFilter(
      () => this.pubsub.asyncIterableIterator<RelayedEvent<T>>(routingKey),
      (event?: RelayedEvent<T>) => event?.householdId === tenant.householdId,
    )()) as AsyncIterableIterator<RelayedEvent<T>>;
  }
}

/**
 * graphql-ws server options with pluggable auth: `authenticate` gets the connectionParams and
 * returns the tenant (or throws to refuse). The tenant lands on the GraphQL context as `tenant`.
 */
export function graphqlWsOptions(
  authenticate: (
    connectionParams: Record<string, unknown> | undefined,
  ) => Promise<TenantContext>,
): Pick<ServerOptions, 'onConnect' | 'context'> {
  return {
    onConnect: async (ctx) => {
      (ctx.extra as { tenant?: TenantContext }).tenant = await authenticate(
        ctx.connectionParams,
      );
    },
    context: (ctx) => ({
      tenant: (ctx.extra as { tenant?: TenantContext }).tenant,
    }),
  };
}

/** Global: domains inject RealtimeService in their subscription resolvers; the API app imports it once. */
@Global()
@Module({ providers: [RealtimeService], exports: [RealtimeService] })
export class RealtimeModule {}
