import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from './app.module.js';

let app: INestApplication;
let base: string;

beforeAll(async () => {
  app = await NestFactory.create(AppModule, { logger: false });
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
});
afterAll(async () => {
  await app.close();
});

const gql = async (query: string) => {
  const res = await fetch(`${base}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  return (await res.json()) as {
    data?: Record<string, unknown>;
    errors?: { message: string; extensions: { code: string } }[];
  };
};

describe('api', () => {
  it('GET /health returns ok', async () => {
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });

  it('serves the ping query', async () => {
    expect((await gql('{ ping }')).data).toEqual({ ping: 'pong' });
  });

  it('registers the Money scalar in the schema', async () => {
    const { data } = await gql('{ __type(name: "Money") { kind name } }');
    expect(data).toEqual({ __type: { kind: 'SCALAR', name: 'Money' } });
  });

  it('gives every error an extensions.code', async () => {
    const { errors } = await gql('{ nope }');
    expect(errors?.[0]?.extensions.code).toBe('GRAPHQL_VALIDATION_FAILED');
  });

  it('rejects over-complex queries with QUERY_TOO_COMPLEX', async () => {
    const q = `{ ${Array.from({ length: 1001 }, (_, i) => `p${i}: ping`).join(' ')} }`;
    const { errors } = await gql(q);
    expect(errors?.[0]?.extensions.code).toBe('QUERY_TOO_COMPLEX');
  });
});
