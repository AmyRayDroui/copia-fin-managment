import 'reflect-metadata';
import { AccountsRepository } from '@hl/accounts/server';
import { CategorizationRepository } from '@hl/categorization/server';
import {
  AuthProvider,
  FakeAuthProvider,
  IdentityRepository,
} from '@hl/identity/server';
import { ImportJobRepository } from '@hl/ingestion/server';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from './app.module.js';

// The real app: GraphQL and POST /imports share one authentication (IdentityService) and tenant.
const identity = {
  provision: vi.fn((sub: string) =>
    Promise.resolve({ userId: `user-of-${sub}`, householdId: `hh-of-${sub}` }),
  ),
};
const jobs = { list: vi.fn(async () => []), get: vi.fn(async () => null) };
const accountsRepo = { ownedIds: vi.fn(async () => []) };
const rules = { list: vi.fn(async () => []) };

let app: INestApplication;
let host: string;
let fake: FakeAuthProvider;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(IdentityRepository)
    .useValue(identity)
    .overrideProvider(AccountsRepository)
    .useValue(accountsRepo)
    .overrideProvider(ImportJobRepository)
    .useValue(jobs)
    .overrideProvider(CategorizationRepository)
    .useValue(rules)
    .compile();
  app = moduleRef.createNestApplication({ logger: false });
  await app.listen(0, '127.0.0.1');
  host = `127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  fake = app.get(AuthProvider);
});
afterAll(async () => {
  await app.close();
});

const gql = async (query: string, token?: string) => {
  const res = await fetch(`http://${host}/graphql`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify({ query }),
  });
  return (await res.json()) as {
    data?: Record<string, unknown> | null;
    errors?: { extensions: { code: string } }[];
  };
};

describe('ingestion and categorization over HTTP', () => {
  it('scopes importJobs and rules by the household of the token', async () => {
    const res = await gql(
      '{ importJobs { id } rules { id } }',
      fake.sign('u1'),
    );
    expect(res.errors).toBeUndefined();
    expect(res.data).toEqual({ importJobs: [], rules: [] });
    expect(jobs.list).toHaveBeenCalledWith('hh-of-u1', 50);
    expect(rules.list).toHaveBeenCalledWith('hh-of-u1');
  });

  it('requires auth on GraphQL', async () => {
    expect(
      (await gql('{ importJobs { id } }')).errors?.[0]?.extensions.code,
    ).toBe('UNAUTHENTICATED');
  });

  it('authenticates POST /imports with the same token, and never trusts a householdId field', async () => {
    const form = () => {
      const f = new FormData();
      f.set('file', new Blob(['a,b']), 'a.csv');
      f.set('accountId', 'x');
      f.set('householdId', 'hh-other');
      return f;
    };
    const anon = await fetch(`http://${host}/imports`, {
      method: 'POST',
      body: form(),
    });
    expect(anon.status).toBe(401);
    expect(await anon.json()).toEqual({ code: 'UNAUTHENTICATED' });
    // with a valid token the request is processed in the token's household: an unknown account -> 404
    const res = await fetch(`http://${host}/imports`, {
      method: 'POST',
      headers: { authorization: `Bearer ${fake.sign('u1')}` },
      body: form(),
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ code: 'ACCOUNT_NOT_FOUND' });
  });
});
