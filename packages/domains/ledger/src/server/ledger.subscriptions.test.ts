import 'reflect-metadata';
import type { RealtimeService } from '@hl/realtime/server';
import { NestFactory } from '@nestjs/core';
import {
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import { printSchema } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import { LedgerResolver } from './ledger.resolver.js';
import {
  LedgerSubscriptionsResolver,
  toPayload,
} from './ledger.subscriptions.js';

describe('LedgerSubscriptionsResolver', () => {
  it('exposes transactionsChanged with no householdId anywhere', async () => {
    const app = await NestFactory.createApplicationContext(
      GraphQLSchemaBuilderModule,
      { logger: false },
    );
    const sdl = printSchema(
      await app
        .get(GraphQLSchemaFactory)
        .create([LedgerResolver, LedgerSubscriptionsResolver]),
    );
    await app.close();
    expect(sdl).toContain('transactionsChanged: TransactionsChanged!');
    expect(sdl.toLowerCase()).not.toContain('householdid');
  });

  it('subscribes the caller tenant to ledger.transactions.changed', () => {
    const realtime = { subscribe: vi.fn() };
    new LedgerSubscriptionsResolver(
      realtime as unknown as RealtimeService,
    ).transactionsChanged({ householdId: 'hh-a' });
    expect(realtime.subscribe).toHaveBeenCalledWith(
      { householdId: 'hh-a' },
      'ledger.transactions.changed',
    );
  });

  it('exposes only the count', () => {
    expect(toPayload({ count: 2, householdId: 'x' } as never)).toEqual({
      count: 2,
    });
  });
});
