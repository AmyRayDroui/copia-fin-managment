import 'reflect-metadata';
import { AccountsService } from '@hl/accounts/server';
import { BillsService } from '@hl/bills/server';
import { GoalsService } from '@hl/goals/server';
import { LedgerService } from '@hl/ledger/server';
import { NetWorthService } from '@hl/networth/server';
import { Global, Module, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { GraphQLError } from 'graphql';
import type { AddressInfo } from 'node:net';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { CSV_START, exportKinds } from '../shared/index.js';
import { translator } from './catalog.js';
import { readFilter } from './exports.controller.js';
import { ExportsModule } from './exports.module.js';

const error = (code: string) =>
  new GraphQLError(code, { extensions: { code } });
const row = (id: string, amount: number) => ({
  id,
  date: '2026-01-31',
  accountId: 'a',
  description: `Demo ${id}`,
  merchant: null,
  amount,
  currency: 'ILS',
  categoryId: 'groceries',
  kind: 'regular',
  counterpartAccountId: null,
  origin: 'import',
  note: null,
});
const page = (rows: ReturnType<typeof row>[], next: string | null) => ({
  edges: rows.map((node) => ({ cursor: node.id, node })),
  pageInfo: { hasNextPage: next !== null, endCursor: next },
});
const transactions = vi.fn();
const services = [
  [AccountsService, { list: async () => [{ id: 'a', name: 'Bank' }] }],
  [
    LedgerService,
    {
      transactions,
      categories: async () => [
        { id: 'groceries', systemKey: 'groceries', name: null },
        { id: 'own', systemKey: null, name: 'Mine' },
      ],
    },
  ],
  [
    BillsService,
    {
      list: async () => [
        {
          name: 'Rent',
          expectedAmount: 5000,
          isEstimate: false,
          everyMonths: 1,
          startsOn: '2026-01-01',
          endsOn: null,
          accountId: 'a',
          categoryId: 'own',
        },
      ],
    },
  ],
  [
    NetWorthService,
    {
      holdings: async () => [
        {
          id: 'h',
          kind: 'savings',
          name: 'Plan',
          closedOn: null,
          valuations: [{ date: '2026-01-31', value: 5 }],
        },
      ],
    },
  ],
  [
    GoalsService,
    {
      list: async () => [
        {
          name: 'Trip',
          target: 100,
          targetDate: null,
          saved: 5,
          linkedAccountId: null,
          linkedHoldingId: 'h',
        },
      ],
    },
  ],
] as const;

@Global()
@Module({
  providers: services.map(([provide, useValue]) => ({ provide, useValue })),
  exports: services.map(([provide]) => provide),
})
class Services {}

let app: INestApplication;
let url: string;
beforeAll(async () => {
  app = await NestFactory.create(
    {
      module: class TestRoot {},
      imports: [
        Services,
        ExportsModule.registerAsync({
          useFactory: () => ({
            authenticate: async (a: string | undefined) => {
              if (a !== 'Bearer ok') throw error('UNAUTHENTICATED');
              return { householdId: 'hh-a' };
            },
          }),
        }),
      ],
    },
    { logger: false },
  );
  await app.listen(0, '127.0.0.1');
  url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/exports`;
});
afterAll(() => app.close());
beforeEach(() => {
  transactions.mockReset().mockResolvedValue(page([], null));
});

const get = (
  kind: string,
  body: object = {},
  headers: Record<string, string> = { authorization: 'Bearer ok' },
) =>
  fetch(`${url}/${kind}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
/** `text()` would drop the encoding mark. */
const raw = async (r: Response) =>
  Buffer.from(await r.arrayBuffer()).toString();

describe('POST /exports/:kind', () => {
  it('writes every page, as a file to save', async () => {
    transactions
      .mockResolvedValueOnce(page([row('1', -12.5), row('2', 3)], 'after-2'))
      .mockResolvedValueOnce(page([row('3', -1)], null));
    const res = await get('transactions', {
      locale: 'en',
      filter: { from: '2026-01-01', text: 'Demo', householdId: 'hh-b' },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="copia-transactions.csv"',
    );
    const lines = (await raw(res)).split('\r\n');
    expect(lines).toHaveLength(5);
    expect(lines[0]).toMatch(new RegExp(`^${CSV_START}Date,Account,`));
    expect(lines[1]).toBe(
      '2026-01-31,Bank,Demo 1,,-12.5,ILS,Groceries,Regular,,Imported,',
    );
    expect(transactions.mock.calls).toEqual([
      [
        { householdId: 'hh-a' },
        { from: '2026-01-01', text: 'Demo' },
        undefined,
        200,
      ],
      [
        { householdId: 'hh-a' },
        { from: '2026-01-01', text: 'Demo' },
        'after-2',
        200,
      ],
    ]);
  });

  it.each([
    ['bills', 'Rent,5000,לא,1,2026-01-01,,Bank,Mine'],
    ['valuations', 'Plan,חיסכון,2026-01-31,5,'],
    ['goals', 'Trip,100,,5,Plan'],
  ])('writes %s, in Hebrew', async (kind, line) => {
    const [header, first] = (
      await raw(await get(kind, { locale: 'he' }))
    ).split('\r\n');
    expect(header).toContain('שם,');
    expect(first).toBe(line);
  });

  it('answers errors as codes, before any file starts', async () => {
    const answer = async (r: Response) => [r.status, await r.json()];
    expect(await answer(await get('goals', {}, {}))).toEqual([
      401,
      { code: 'UNAUTHENTICATED' },
    ]);
    expect(await answer(await get('passwords'))).toEqual([
      404,
      { code: 'EXPORT_NOT_FOUND' },
    ]);
    transactions.mockRejectedValueOnce(error('INVALID_FILTER'));
    expect(await answer(await get('transactions'))).toEqual([
      400,
      { code: 'INVALID_FILTER' },
    ]);
    const broken = await fetch(`${url}/goals`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ok',
      },
      body: '{',
    });
    expect(broken.status).toBe(400);
  });

  it('a failure halfway breaks the download: half a file never looks complete', async () => {
    transactions
      .mockResolvedValueOnce(page([row('1', -12.5)], 'after-1'))
      .mockRejectedValueOnce(new Error('database gone'));
    await expect(
      get('transactions').then((r) => r.arrayBuffer()),
    ).rejects.toThrow();
  });
});

describe('translator', () => {
  it('knows every text a file uses, in both languages', () => {
    for (const locale of ['en', 'he'] as const) {
      const t = translator(locale);
      for (const kind of exportKinds)
        expect(t(`exports.files.${kind}`)).not.toContain('exports.');
      expect(t('networth.kinds.mortgage')).not.toContain('networth.');
      expect(t('ledger.categories.uncategorized')).not.toContain('ledger.');
      expect(t('exports.nope.nope')).toBe('exports.nope.nope');
    }
  });
});

it('readFilter takes only known fields, as text', () => {
  expect(readFilter(undefined)).toEqual({});
  expect(
    readFilter({
      filter: { from: '', to: 5, kind: 'transfer', uncategorized: true },
    }),
  ).toEqual({ kind: 'transfer' });
});
