import 'reflect-metadata';
import type { RealtimeService } from '@hl/realtime/server';
import { NestFactory } from '@nestjs/core';
import {
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import { printSchema } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import { ImportsResolver } from './imports.resolver.js';
import {
  ImportsSubscriptionsResolver,
  toImportProgress,
} from './imports.subscriptions.js';

describe('ImportsSubscriptionsResolver', () => {
  it('exposes importProgress with no householdId anywhere', async () => {
    const app = await NestFactory.createApplicationContext(
      GraphQLSchemaBuilderModule,
      { logger: false },
    );
    const sdl = printSchema(
      await app
        .get(GraphQLSchemaFactory)
        .create([ImportsResolver, ImportsSubscriptionsResolver]),
    );
    await app.close();
    expect(sdl).toContain('importProgress: ImportProgress!');
    expect(sdl.toLowerCase()).not.toContain('householdid');
  });

  it('subscribes the caller tenant to the four import events', () => {
    const realtime = { subscribe: vi.fn() };
    new ImportsSubscriptionsResolver(
      realtime as unknown as RealtimeService,
    ).importProgress({ householdId: 'hh-a' });
    expect(realtime.subscribe).toHaveBeenCalledWith({ householdId: 'hh-a' }, [
      'ingestion.import.started',
      'ingestion.import.progress',
      'ingestion.import.completed',
      'ingestion.import.failed',
    ]);
  });

  it('maps events, dropping the routing-key prefix and the householdId', () => {
    expect(
      toImportProgress({
        importJobId: 'j1',
        event: 'ingestion.import.progress',
        total: 3,
        inserted: 2,
        duplicates: 1,
        failed: 0,
        householdId: 'hh-a',
      } as never),
    ).toEqual({
      importJobId: 'j1',
      event: 'progress',
      total: 3,
      inserted: 2,
      duplicates: 1,
      failed: 0,
      error: null,
    });
    expect(
      toImportProgress({ importJobId: 'j1', event: 'x', error: 'E' }),
    ).toMatchObject({ event: 'x', total: null, error: 'E' });
  });
});
