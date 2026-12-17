import type { MessagingService } from '@hl/messaging/server';
import { ServiceUnavailableException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReadyController, type ReadyDb } from './ready.controller.js';

const make = (db: Partial<ReadyDb>, ping: () => Promise<void>) => {
  const fullDb = {
    $queryRaw: vi.fn(async () => [{ '?column?': 1 }]),
    $disconnect: vi.fn(async () => {}),
    ...db,
  } as ReadyDb;
  const controller = new ReadyController(fullDb, {
    ping,
  } as unknown as MessagingService);
  return { controller, db: fullDb };
};

const failure = async (p: Promise<unknown>) => {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ServiceUnavailableException);
  return (err as ServiceUnavailableException).getResponse();
};

afterEach(() => {
  vi.useRealTimers();
});

describe('GET /ready', () => {
  it('is ok when the database and RabbitMQ answer', async () => {
    const { controller, db } = make({}, async () => {});
    expect(await controller.check()).toEqual({
      status: 'ok',
      checks: { database: 'up', rabbitmq: 'up' },
    });
    expect(db.$queryRaw).toHaveBeenCalledOnce();
  });

  it('503 names the database when only it is down', async () => {
    const { controller } = make(
      { $queryRaw: vi.fn().mockRejectedValue(new Error('boom')) },
      async () => {},
    );
    expect(await failure(controller.check())).toEqual({
      status: 'unavailable',
      checks: { database: 'down', rabbitmq: 'up' },
    });
  });

  it('503 names RabbitMQ when only it is down', async () => {
    const { controller } = make({}, () => Promise.reject(new Error('refused')));
    expect(await failure(controller.check())).toEqual({
      status: 'unavailable',
      checks: { database: 'up', rabbitmq: 'down' },
    });
  });

  it('never leaks the driver error, connection strings included', async () => {
    const { controller } = make(
      {
        $queryRaw: vi
          .fn()
          .mockRejectedValue(new Error('postgresql://u:secret@db/x refused')),
      },
      () => Promise.reject(new Error('amqp://u:secret@mq refused')),
    );
    const body = await failure(controller.check());
    expect(JSON.stringify(body)).not.toMatch(/secret|postgresql|amqp/);
    expect(body).toMatchObject({
      checks: { database: 'down', rabbitmq: 'down' },
    });
  });

  it('treats a hung dependency as down after the timeout', async () => {
    vi.useFakeTimers();
    const { controller } = make({}, () => new Promise<void>(() => {}));
    const pending = failure(controller.check());
    await vi.advanceTimersByTimeAsync(3001);
    expect(await pending).toMatchObject({ checks: { rabbitmq: 'down' } });
  });

  it('disconnects its database connection on shutdown', async () => {
    const { controller, db } = make({}, async () => {});
    await controller.onModuleDestroy();
    expect(db.$disconnect).toHaveBeenCalledOnce();
  });
});
