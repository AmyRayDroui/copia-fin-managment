import { MessagingService } from '@hl/messaging/server';
import type { TenantContext } from '@hl/tenancy';
import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import { PubSub, withFilter } from 'graphql-subscriptions';
import type { ServerOptions } from 'graphql-ws';
import { ACCESS_CHANGED } from '../shared/index.js';

/** Events relayed to clients must carry the tenant they belong to. */
export interface TenantEvent {
  householdId: string;
}

/** What subscribers receive: the broker payload plus the routing key it arrived on. */
export type RelayedEvent<T extends TenantEvent = TenantEvent> = T & {
  event: string;
};

/** Whose sockets to close: one user's in a tenant, or (without `userId`) everyone's in it. */
export interface AccessChange extends TenantEvent {
  userId?: string;
}

/** "Service restart": graphql-ws clients reconnect on it, and so authenticate again. */
export const RECONNECT_CODE = 1012;

interface OpenSocket {
  tenant: TenantContext & { userId?: string };
  close(code: number): void;
}

@Injectable()
export class RealtimeService {
  private readonly log = new Logger(RealtimeService.name);
  private readonly pubsub = new PubSub();
  private readonly sockets = new Map<object, OpenSocket>();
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
        if (routingKey === ACCESS_CHANGED) this.closeSockets(event);
        void this.pubsub.publish(routingKey, { ...event, event: routingKey });
      })
      .catch((err: unknown) => {
        this.bridge = undefined;
        throw err;
      });
    return this.bridge;
  }

  /** The tenant of a socket is fixed when it connects, so remember it to close it when that is stale. */
  socketOpened(key: object, socket: OpenSocket): void {
    this.sockets.set(key, socket);
  }
  socketClosed(key: object): void {
    this.sockets.delete(key);
  }

  private closeSockets(change: AccessChange): void {
    for (const [key, { tenant, close }] of this.sockets)
      if (
        tenant.householdId === change.householdId &&
        (change.userId === undefined || tenant.userId === change.userId)
      ) {
        this.sockets.delete(key);
        close(RECONNECT_CODE);
      }
  }

  /**
   * Closes the matching sockets here at once and on every other API instance through the broker;
   * clients reconnect with the access they have now. Never throws: the change itself is committed.
   */
  async disconnect(change: AccessChange): Promise<void> {
    this.closeSockets(change);
    try {
      await this.messaging.publish(ACCESS_CHANGED, change);
    } catch (e) {
      this.log.warn(`could not publish ${ACCESS_CHANGED}: ${String(e)}`);
    }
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
 * returns the tenant (or throws to refuse). The tenant lands on the GraphQL context as `tenant`,
 * with `viaSocket` because it dates from the connect: guards must check that it still holds.
 */
export function graphqlWsOptions(
  authenticate: (
    connectionParams: Record<string, unknown> | undefined,
  ) => Promise<TenantContext>,
  sockets?: Pick<RealtimeService, 'socketOpened' | 'socketClosed'>,
): Pick<ServerOptions, 'onConnect' | 'onClose' | 'context'> {
  return {
    onConnect: async (ctx) => {
      const extra = ctx.extra as {
        tenant?: TenantContext;
        socket?: { close(code: number): void };
      };
      const tenant = await authenticate(ctx.connectionParams);
      extra.tenant = tenant;
      sockets?.socketOpened(extra, {
        tenant,
        close: (code) => extra.socket?.close(code),
      });
    },
    onClose: (ctx) => sockets?.socketClosed(ctx.extra as object),
    context: (ctx) => ({
      tenant: (ctx.extra as { tenant?: TenantContext }).tenant,
      viaSocket: true,
    }),
  };
}

/** Global: domains inject RealtimeService in their subscription resolvers; the API app imports it once. */
@Global()
@Module({ providers: [RealtimeService], exports: [RealtimeService] })
export class RealtimeModule {}
