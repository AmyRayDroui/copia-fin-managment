import { RealtimeService } from '@hl/realtime/server';
import { Tenant, TenantGuard, type TenantContext } from '@hl/tenancy/server';
import { Inject, UseGuards } from '@nestjs/common';
import {
  Field,
  Int,
  ObjectType,
  Resolver,
  Subscription,
} from '@nestjs/graphql';
import { TRANSACTIONS_CHANGED } from '../shared/index.js';

@ObjectType('TransactionsChanged')
export class TransactionsChangedObject {
  /** How many transactions the write touched; clients refetch or update their cache. */
  @Field(() => Int) count!: number;
}

export const toPayload = (e: { count: number }) => ({ count: e.count });

/** API-only (the worker has no GraphQL surface). Tenant comes from the WS connection context. */
@Resolver()
@UseGuards(TenantGuard)
export class LedgerSubscriptionsResolver {
  constructor(
    @Inject(RealtimeService) private readonly realtime: RealtimeService,
  ) {}

  @Subscription(() => TransactionsChangedObject, { resolve: toPayload })
  transactionsChanged(@Tenant() t: TenantContext) {
    return this.realtime.subscribe(t, TRANSACTIONS_CHANGED);
  }
}
