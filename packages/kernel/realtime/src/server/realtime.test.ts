import { execSync } from 'node:child_process';
import { MessagingService } from '@hl/messaging/server';
import {
  RabbitMQContainer,
  type StartedRabbitMQContainer,
} from '@testcontainers/rabbitmq';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  graphqlWsOptions,
  RealtimeService,
  type TenantEvent,
} from './index.js';

const dockerUp = (() => {
  try {
    execSync('docker info', { stdio: 'ignore', timeout: 10_000 });
    return true;
  } catch {
    return false;
  }
})();

describe('graphqlWsOptions', () => {
  it('stores the authenticated tenant for the context', async () => {
    const opts = graphqlWsOptions(async (p) => ({
      householdId: String(p?.token),
    }));
    const extra = {};
    await opts.onConnect!({
      connectionParams: { token: 'h1' },
      extra,
    } as never);
    expect(await (opts.context as (c: unknown) => unknown)({ extra })).toEqual({
      tenant: { householdId: 'h1' },
    });
  });
});

describe.skipIf(!dockerUp)('realtime (RabbitMQ via testcontainers)', () => {
  let rabbit: StartedRabbitMQContainer;
  let messaging: MessagingService;

  beforeAll(async () => {
    rabbit = await new RabbitMQContainer('rabbitmq:4-alpine').start();
    messaging = new MessagingService(rabbit.getAmqpUrl());
  }, 120_000);

  afterAll(async () => {
    await messaging?.onModuleDestroy();
    await rabbit?.stop();
  });

  it('does not deliver tenant A events to a tenant B subscriber', async () => {
    const realtime = new RealtimeService(messaging);
    await realtime.onModuleInit();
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

    expect(gotA).toEqual([{ householdId: 'A', n: 1 }]);
    expect(gotB).toEqual([]);
  }, 30_000);
});
