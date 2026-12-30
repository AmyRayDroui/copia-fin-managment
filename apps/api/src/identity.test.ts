import 'reflect-metadata';
import {
  AuthProvider,
  FakeAuthProvider,
  IdentityRepository,
} from '@hl/identity/server';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createClient, type Client } from 'graphql-ws';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { AppModule } from './app.module.js';

// The real app (guard, context, resolvers, WS) with only the Prisma repository swapped out.
const repo = {
  provision: vi.fn((sub: string) =>
    Promise.resolve({ userId: `user-of-${sub}`, householdId: `hh-of-${sub}` }),
  ),
  roleOf: vi.fn(() => Promise.resolve('owner')),
  findUser: vi.fn((id: string) => Promise.resolve({ id, locale: 'he' })),
  findHousehold: vi.fn((id: string) =>
    Promise.resolve({
      id,
      members: [{ id: 'm1', userId: 'u1', role: 'owner' }],
    }),
  ),
};

let app: INestApplication;
let host: string;
let fake: FakeAuthProvider;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(IdentityRepository)
    .useValue(repo)
    .compile();
  app = moduleRef.createNestApplication({ logger: false });
  await app.listen(0, '127.0.0.1');
  host = `127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  fake = app.get(AuthProvider);
});
afterAll(async () => {
  await app.close();
});

const gql = async (query: string, authorization?: string) => {
  const res = await fetch(`http://${host}/graphql`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(authorization && { authorization }),
    },
    body: JSON.stringify({ query }),
  });
  return (await res.json()) as {
    data?: Record<string, unknown> | null;
    errors?: { extensions: { code: string } }[];
  };
};

describe('identity over HTTP', () => {
  it('resolves me and household for a valid token, scoped by the token only', async () => {
    const auth = `Bearer ${fake.sign('clerk_a')}`;
    const { data } = await gql('{ me { id locale } household { id } }', auth);
    expect(data).toEqual({
      me: { id: 'user-of-clerk_a', locale: 'he' },
      household: { id: 'hh-of-clerk_a' },
    });
    expect(repo.findHousehold).toHaveBeenLastCalledWith('hh-of-clerk_a');
  });

  it.each([
    ['no token', undefined],
    ['a malformed header', 'Basic abc'],
    ['a garbage token', 'Bearer nope'],
    [
      'an expired token',
      `Bearer ${new FakeAuthProvider('x', 'test').sign('u')}`,
    ],
  ])('answers %s with UNAUTHENTICATED', async (_, auth) => {
    const res = await gql('{ me { id } }', auth);
    expect(res.errors?.[0]?.extensions.code).toBe('UNAUTHENTICATED');
    expect(res.data).toBeNull();
  });

  it('keeps public operations public', async () => {
    expect((await gql('{ ping }')).data).toEqual({ ping: 'pong' });
  });
});

describe('identity over graphql-ws', () => {
  const connect = (connectionParams?: Record<string, unknown>): Client =>
    createClient({
      url: `ws://${host}/graphql`,
      webSocketImpl: WebSocket,
      connectionParams,
      retryAttempts: 0,
    });

  const run = (client: Client, query: string) =>
    new Promise<unknown>((resolve, reject) => {
      let result: unknown;
      client.subscribe(
        { query },
        {
          next: (v) => (result = v),
          error: reject,
          complete: () => resolve(result),
        },
      );
    });

  it('authenticates on connect and resolves me', async () => {
    const client = connect({
      authorization: `Bearer ${fake.sign('clerk_ws')}`,
    });
    expect(await run(client, '{ me { id } }')).toEqual({
      data: { me: { id: 'user-of-clerk_ws' } },
    });
    await client.dispose();
  });

  it.each([
    ['no token', {}],
    ['a bad token', { authorization: 'Bearer nope' }],
  ])('refuses the connection with %s', async (_, params) => {
    const client = connect(params);
    await expect(run(client, '{ me { id } }')).rejects.toBeDefined();
    await client.dispose();
  });
});
