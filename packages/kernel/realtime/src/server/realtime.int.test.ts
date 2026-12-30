import { MessagingService } from '@hl/messaging/server';
import {
  RabbitMQContainer,
  type StartedRabbitMQContainer,
} from '@testcontainers/rabbitmq';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RealtimeService, type TenantEvent } from './index.js';

describe('realtime (RabbitMQ via testcontainers)', () => {
  let rabbit: StartedRabbitMQContainer;
  let messaging: MessagingService;

  beforeAll(async () => {
    rabbit = await new RabbitMQContainer('rabbitmq:4-alpine')
      .withStartupTimeout(90_000)
      .start();
    messaging = new MessagingService(rabbit.getAmqpUrl());
  }, 120_000);

  afterAll(async () => {
    await messaging?.onModuleDestroy();
    await rabbit?.stop();
  });

  it('does not deliver tenant A events to a tenant B subscriber', async () => {
    const realtime = new RealtimeService(messaging);
    const a = await realtime.subscribe<TenantEvent & { n: number }>(
      { householdId: 'A' },
      'x.changed',
    );
    const b = await realtime.subscribe<TenantEvent & { n: number }>(
      { householdId: 'B' },
      'x.changed',
    );
    const gotA: unknown[] = [];
    const gotB: unknown[] = [];
    void (async () => {
      for await (const e of a) gotA.push(e);
    })();
    void (async () => {
      for await (const e of b) gotB.push(e);
    })();

    await messaging.publish('x.changed', { householdId: 'A', n: 1 });
    await new Promise((r) => setTimeout(r, 1000));
    await a.return?.();
    await b.return?.();

    expect(gotA).toEqual([{ householdId: 'A', n: 1, event: 'x.changed' }]);
    expect(gotB).toEqual([]);
  }, 30_000);
});
