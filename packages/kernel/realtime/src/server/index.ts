import { MessagingService } from '@hl/messaging/server';
import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable, Module, type OnModuleInit } from '@nestjs/common';
import { PubSub, withFilter } from 'graphql-subscriptions';
import type { ServerOptions } from 'graphql-ws';

/** Events relayed to clients must carry the tenant they belong to. */
export interface TenantEvent {
  householdId: string;
}

@Injectable()
export class RealtimeService implements OnModuleInit {
  private readonly pubsub = new PubSub();

  constructor(
    @Inject(MessagingService) private readonly messaging: MessagingService,
  ) {}

  /** Per-instance exclusive queue on `events` -> in-process PubSub. */
  async onModuleInit(): Promise<void> {
    await this.messaging.subscribe<TenantEvent>(['#'], (event, routingKey) => {
      void this.pubsub.publish(routingKey, event);
    });
  }

  /** Subscription resolver helper: only events of the caller's tenant are delivered. */
  async subscribe<T extends TenantEvent>(
    tenant: TenantContext,
    routingKey: string,
  ): Promise<AsyncIterableIterator<T>> {
    return (await withFilter(
      () => this.pubsub.asyncIterableIterator<T>(routingKey),
      (event?: T) => event?.householdId === tenant.householdId,
    )()) as AsyncIterableIterator<T>;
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

@Module({ providers: [RealtimeService], exports: [RealtimeService] })
export class RealtimeModule {}
