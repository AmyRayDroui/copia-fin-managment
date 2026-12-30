// T6.1/T6.2: subscriptions over graphql-ws against a real RabbitMQ. The publisher is a separate
// connection (standing in for the worker process); Postgres is never contacted.
import 'reflect-metadata';
import {
  AuthProvider,
  IdentityRepository,
  type FakeAuthProvider,
} from '@hl/identity/server';
import { MessagingService } from '@hl/messaging/server';
import { ACCESS_CHANGED } from '@hl/realtime';
import { RECONNECT_CODE } from '@hl/realtime/server';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  RabbitMQContainer,
  type StartedRabbitMQContainer,
} from '@testcontainers/rabbitmq';
import { createClient, type Client } from 'graphql-ws';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';

let rabbit: StartedRabbitMQContainer;
let app: INestApplication;
let publisher: MessagingService;
let host: string;
let fake: FakeAuthProvider;
const clients: Client[] = [];
/** Users who are no longer in the household their socket connected with. */
const removed = new Set<string>();

beforeAll(async () => {
  rabbit = await new RabbitMQContainer('rabbitmq:4-alpine')
    .withStartupTimeout(90_000)
    .start();
  process.env['RABBITMQ_URL'] = rabbit.getAmqpUrl();
  process.env['DATABASE_URL'] = 'postgresql://unused:unused@127.0.0.1:1/unused';
  process.env['LOG_LEVEL'] = 'silent';
  const { AppModule } = await import('./app.module.js');
  const repo = {
    provision: (sub: string) =>
      Promise.resolve({
        userId: `user-of-${sub}`,
        householdId: removed.has(sub) ? `new-hh-of-${sub}` : `hh-of-${sub}`,
      }),
    roleOf: (userId: string, householdId: string) =>
      Promise.resolve(
        [...removed].some((s) => householdId === `hh-of-${s}`)
          ? null
          : 'member',
      ),
  };
  app = (
    await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(IdentityRepository)
      .useValue(repo)
      .compile()
  ).createNestApplication({ logger: false });
  await app.listen(0, '127.0.0.1');
  host = `127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  fake = app.get(AuthProvider);
  publisher = new MessagingService(rabbit.getAmqpUrl());
  // The insights queue is declared by the API in the background; wait until it is bound.
  await new Promise((r) => setTimeout(r, 1500));
}, 120_000);

afterAll(async () => {
  await Promise.all(clients.map((c) => c.dispose()));
  await publisher?.onModuleDestroy();
  await app?.close();
  await rabbit?.stop();
});

const connect = (sub?: string, params?: Record<string, unknown>): Client => {
  const c = createClient({
    url: `ws://${host}/graphql`,
    webSocketImpl: WebSocket,
    connectionParams: sub
      ? { authorization: `Bearer ${fake.sign(sub)}` }
      : params,
    retryAttempts: 0,
  });
  clients.push(c);
  return c;
};

/** Collects `next` payloads; resolves once the server has accepted the subscription. */
const listen = async (client: Client, query: string) => {
  const got: unknown[] = [];
  let error: unknown;
  client.subscribe(
    { query },
    {
      next: (v) => got.push(v.data),
      error: (e) => (error = e),
      complete: () => {},
    },
  );
  await new Promise((r) => setTimeout(r, 1000)); // connect + bridge queue bound
  return { got, error: () => error };
};
const settle = () => new Promise((r) => setTimeout(r, 1500));

describe('subscriptions (graphql-ws + RabbitMQ)', () => {
  it('GET /ready reports the unreachable database and the live RabbitMQ', async () => {
    const res = await fetch(`http://${host}/ready`);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({
      status: 'unavailable',
      checks: { database: 'down', rabbitmq: 'up' },
    });
  });

  it('delivers events from another process to the same household only', async () => {
    const a = await listen(
      connect('A'),
      'subscription { transactionsChanged { count } }',
    );
    const aImport = await listen(
      connect('A'),
      'subscription { importProgress { importJobId event inserted error } }',
    );
    const aSummary = await listen(
      connect('A'),
      'subscription { summaryChanged { changed } }',
    );
    const b = await listen(
      connect('B'),
      'subscription { transactionsChanged { count } }',
    );
    const bImport = await listen(
      connect('B'),
      'subscription { importProgress { importJobId } }',
    );
    const bSummary = await listen(
      connect('B'),
      'subscription { summaryChanged { changed } }',
    );

    await publisher.publish('ledger.transactions.changed', {
      householdId: 'hh-of-A',
      count: 3,
    });
    await publisher.publish('ingestion.import.progress', {
      householdId: 'hh-of-A',
      importJobId: 'job-1',
      inserted: 2,
    });
    await publisher.publish('ingestion.import.failed', {
      householdId: 'hh-of-A',
      importJobId: 'job-1',
      error: 'IMPORT_PROCESSING_FAILED',
    });
    await settle();

    expect(a.got).toEqual([{ transactionsChanged: { count: 3 } }]);
    expect(aImport.got).toEqual([
      {
        importProgress: {
          importJobId: 'job-1',
          event: 'progress',
          inserted: 2,
          error: null,
        },
      },
      {
        importProgress: {
          importJobId: 'job-1',
          event: 'failed',
          inserted: null,
          error: 'IMPORT_PROCESSING_FAILED',
        },
      },
    ]);
    // T6.2: insights consumed the ledger event and emitted insights.summary.changed.
    expect(aSummary.got).toEqual([{ summaryChanged: { changed: true } }]);
    // Another household receives nothing.
    expect(b.got).toEqual([]);
    expect(bImport.got).toEqual([]);
    expect(bSummary.got).toEqual([]);
    expect([a, aImport, aSummary, b].map((s) => s.error())).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  }, 60_000);

  it('a removed member gets nothing over a socket that is already open', async () => {
    const query = 'subscription { transactionsChanged { count } }';
    const closed: number[] = [];
    const client = createClient({
      url: `ws://${host}/graphql`,
      webSocketImpl: WebSocket,
      connectionParams: () => ({ authorization: `Bearer ${fake.sign('C')}` }),
      retryAttempts: 5,
      retryWait: () => new Promise((r) => setTimeout(r, 50)),
      on: { closed: (e) => closed.push((e as CloseEvent).code) },
    });
    clients.push(client);
    const c = await listen(client, query);
    const change = (householdId: string, count: number) =>
      publisher.publish('ledger.transactions.changed', { householdId, count });
    await change('hh-of-C', 1);
    await settle();
    expect(c.got).toEqual([{ transactionsChanged: { count: 1 } }]);

    // Removal: another API instance announces it, and this one closes the socket.
    removed.add('C');
    const access = { householdId: 'hh-of-C', userId: 'user-of-C' };
    await publisher.publish(ACCESS_CHANGED, access);
    await settle();
    expect(closed).toEqual([RECONNECT_CODE]);
    // The client reconnected by itself, now as a member of the new household only.
    await change('hh-of-C', 2);
    await change('new-hh-of-C', 3);
    await settle();
    expect(c.got.slice(1)).toEqual([{ transactionsChanged: { count: 3 } }]);
  }, 30_000);

  it('refuses a new operation on an open socket once the user is no longer a member', async () => {
    const client = connect('D');
    await listen(client, 'subscription { summaryChanged { changed } }');
    removed.add('D'); // no announcement: the check on each operation has to catch it
    const again = await listen(client, 'query { me { id } }');
    expect(again.got).toEqual([null]);
  });

  it.each([
    ['no token', undefined, {}],
    ['a bad token', undefined, { authorization: 'Bearer nope' }],
  ])('refuses the connection with %s', async (_, sub, params) => {
    const client = connect(sub, params);
    await expect(
      new Promise((resolve, reject) =>
        client.subscribe(
          { query: 'subscription { transactionsChanged { count } }' },
          { next: resolve, error: reject, complete: () => resolve(undefined) },
        ),
      ),
    ).rejects.toBeDefined();
  });
});
