import { execSync } from 'node:child_process';
import {
  RabbitMQContainer,
  type StartedRabbitMQContainer,
} from '@testcontainers/rabbitmq';
import { connect } from 'amqplib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MessagingService } from './index.js';

const dockerUp = (() => {
  try {
    execSync('docker info', { stdio: 'ignore', timeout: 10_000 });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!dockerUp)('messaging (RabbitMQ via testcontainers)', () => {
  let rabbit: StartedRabbitMQContainer;
  let svc: MessagingService;

  beforeAll(async () => {
    rabbit = await new RabbitMQContainer('rabbitmq:4-alpine').start();
    svc = new MessagingService(rabbit.getAmqpUrl());
  }, 120_000);

  afterAll(async () => {
    await svc?.onModuleDestroy();
    await rabbit?.stop();
  });

  it('retries a failing handler then dead-letters to the DLQ', async () => {
    let calls = 0;
    await svc.consume<{ n: number }>(
      { name: 'q.test', bindings: ['test.#'], maxAttempts: 3, backoffMs: 100 },
      async () => {
        calls++;
        throw new Error('boom');
      },
    );
    await svc.publish('test.created', { n: 1 });

    const conn = await connect(rabbit.getAmqpUrl());
    const ch = await conn.createChannel();
    let dead = null;
    for (let i = 0; i < 50 && !dead; i++) {
      dead = await ch.get('q.test.dlq', { noAck: true });
      if (!dead) await new Promise((r) => setTimeout(r, 100));
    }
    await conn.close();
    expect(dead && JSON.parse(dead.content.toString())).toEqual({ n: 1 });
    expect(calls).toBe(3);
  }, 30_000);

  it('delivers successful messages once', async () => {
    const got: unknown[] = [];
    await svc.consume(
      { name: 'q.ok', bindings: ['ok.#'], maxAttempts: 3, backoffMs: 100 },
      async (p) => void got.push(p),
    );
    await svc.publish('ok.thing', { a: 1 });
    await new Promise((r) => setTimeout(r, 500));
    expect(got).toEqual([{ a: 1 }]);
  });
});
