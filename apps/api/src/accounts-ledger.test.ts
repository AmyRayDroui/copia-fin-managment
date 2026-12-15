import 'reflect-metadata';
import { AccountsRepository } from '@hl/accounts/server';
import {
  AuthProvider,
  FakeAuthProvider,
  IdentityRepository,
} from '@hl/identity/server';
import { LedgerRepository } from '@hl/ledger/server';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from './app.module.js';

// The real app (guard, context, resolvers) with only the Prisma repositories swapped out.
const identity = {
  provision: vi.fn((sub: string) =>
    Promise.resolve({ userId: `user-of-${sub}`, householdId: `hh-of-${sub}` }),
  ),
};
const accountsRepo = {
  list: vi.fn(async () => [
    {
      id: 'a1',
      name: 'Main',
      type: 'bank',
      currency: 'ILS',
      importSource: null,
    },
  ]),
};
const ledgerRepo = {
  ensureSystemCategories: vi.fn(async () => {}),
  listCategories: vi.fn(async () => []),
  page: vi.fn(async () => []),
};

let app: INestApplication;
let host: string;
let fake: FakeAuthProvider;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(IdentityRepository)
    .useValue(identity)
    .overrideProvider(AccountsRepository)
    .useValue(accountsRepo)
    .overrideProvider(LedgerRepository)
    .useValue(ledgerRepo)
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

describe('accounts and ledger over HTTP', () => {
  it('scopes every read by the household of the token', async () => {
    const token = fake.sign('clerk_x');
    const res = await gql(
      '{ accounts { id name } categories { id } transactions(first: 5) { edges { cursor } pageInfo { hasNextPage } } }',
      token,
    );
    expect(res.errors).toBeUndefined();
    expect(res.data).toMatchObject({
      accounts: [{ id: 'a1', name: 'Main' }],
      transactions: { edges: [], pageInfo: { hasNextPage: false } },
    });
    expect(accountsRepo.list).toHaveBeenLastCalledWith('hh-of-clerk_x');
    expect(ledgerRepo.page).toHaveBeenLastCalledWith(
      'hh-of-clerk_x',
      {},
      null,
      6,
    );
  });

  it('does not accept a householdId argument', async () => {
    const res = await gql(
      '{ accounts(householdId: "hh-other") { id } }',
      fake.sign('c'),
    );
    expect(res.errors).toBeDefined();
    expect(accountsRepo.list).not.toHaveBeenCalledWith('hh-other');
  });

  it.each([
    '{ accounts { id } }',
    '{ categories { id } }',
    '{ transactions { edges { cursor } } }',
  ])('answers %s without a token with UNAUTHENTICATED', async (q) => {
    expect((await gql(q)).errors?.[0]?.extensions.code).toBe('UNAUTHENTICATED');
  });
});
