import 'reflect-metadata';
import type { AccountsService } from '@hl/accounts/server';
import type { BillsService } from '@hl/bills/server';
import { BILLS_CHANGED } from '@hl/bills';
import type { AuthTenant, IdentityService } from '@hl/identity/server';
import type { LedgerService } from '@hl/ledger/server';
import type { MessagingService } from '@hl/messaging/server';
import { NestFactory } from '@nestjs/core';
import {
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import { GraphQLError, printSchema } from 'graphql';
import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONNECTIONS_CHANGED } from '../shared/index.js';
import {
  ConnectionsModule,
  ConnectionsWorkerModule,
} from './connections.module.js';
import type { ConnectionsRepository } from './connections.repository.js';
import { ConnectionsResolver } from './connections.resolver.js';
import { ConnectionsService } from './connections.service.js';
import { ConnectionsWorker } from './connections.worker.js';
import { hashCode, SecretBox, sign } from './crypto.js';
import { DeliveryService, GIVE_UP_MS, retryDelay } from './delivery.service.js';
import {
  IntegrationsController,
  IntegrationsExceptionFilter,
} from './integrations.controller.js';
import type { PeerClient } from './peer-client.js';

const KEY = randomBytes(32).toString('base64');
const OWNER = { householdId: 'hh-a', userId: 'owner' } as AuthTenant;
const refused = (code: string) => ({ extensions: { code } });
const error = (code: string) =>
  new GraphQLError(code, { extensions: { code } });
const box = new SecretBox(KEY);
const link = {
  id: 'link-0001',
  householdId: 'hh-a',
  peerUrl: 'https://chores.example',
  draftAccountId: 'card',
  createdAt: new Date(),
  secretEncrypted: box.seal('link-0001', 'secret'),
  failing: false,
};

function setup(
  options: { key?: string; publicUrl?: string } = {
    key: KEY,
    publicUrl: 'https://copia.example/',
  },
) {
  const repo = {
    transaction: vi.fn(<T>(fn: () => Promise<T>) => fn()),
    links: vi.fn(async () => [link]),
    findLink: vi.fn(async (id: string) => (id === link.id ? link : null)),
    lockLink: vi.fn(async () => link as object | null),
    createLink: vi.fn(async () => true),
    setDraftAccount: vi.fn(async () => true),
    disconnect: vi.fn(async () => true),
    saveCode: vi.fn(async () => {}),
    claimCode: vi.fn(
      async () =>
        ({
          householdId: 'hh-a',
          draftAccountId: 'card' as string | null,
        }) as { householdId: string; draftAccountId: string | null } | null,
    ),
    receive: vi.fn(async () => true),
    connectedHouseholds: vi.fn(async () => ['hh-a']),
    told: vi.fn(async () => []),
    enqueue: vi.fn(async () => {}),
    claimDue: vi.fn(async (): Promise<object[]> => []),
    settle: vi.fn(async () => {}),
    prune: vi.fn(async () => {}),
  };
  const identity = {
    requireOwner: vi.fn(async (t: AuthTenant) => {
      if (t.userId !== 'owner') throw error('FORBIDDEN');
    }),
  };
  const accounts = {
    list: vi.fn(async () => [
      { id: 'bank', currency: 'ILS' },
      { id: 'card', currency: 'ILS' },
    ]),
    assertOwned: vi.fn(async (_t: unknown, ids: string[]) => {
      if (ids[0] !== 'card') throw error('ACCOUNT_NOT_FOUND');
    }),
  };
  const ledger = { createDraft: vi.fn(async () => {}) };
  const messaging = { publish: vi.fn(async () => {}), consume: vi.fn() };
  const peers = {
    assertPublic: vi.fn(async () => {}),
    post: vi.fn(async () => ({
      status: 200,
      body: JSON.stringify({ linkId: link.id, secret: 's'.repeat(43) }),
    })),
  };
  const bills = {
    occurrences: vi.fn(async () => [
      {
        id: 'o1',
        dueDate: new Date().toISOString().slice(0, 10),
        status: 'due',
        bill: { name: 'Demo Power', expectedAmount: 310 },
      },
    ]),
  };
  const service = new ConnectionsService(
    repo as unknown as ConnectionsRepository,
    identity as unknown as IdentityService,
    accounts as unknown as AccountsService,
    ledger as unknown as LedgerService,
    messaging as unknown as MessagingService,
    peers as unknown as PeerClient,
    { databaseUrl: 'x', ...options },
  );
  const delivery = new DeliveryService(
    repo as unknown as ConnectionsRepository,
    bills as unknown as BillsService,
    accounts as unknown as AccountsService,
    peers as unknown as PeerClient,
    options,
  );
  return { repo, accounts, ledger, messaging, peers, service, delivery };
}

describe('ConnectionsService: for people', () => {
  it('is off without a key or an address, and says so', async () => {
    for (const options of [
      {},
      { key: KEY },
      { publicUrl: 'https://x.example' },
    ]) {
      const { service, repo } = setup(options);
      expect(await service.connections(OWNER)).toEqual({
        enabled: false,
        baseUrl: null,
        links: [],
      });
      expect(repo.links).not.toHaveBeenCalled();
      await expect(
        service.createPairingCode(OWNER, 'card'),
      ).rejects.toMatchObject(refused('CONNECTIONS_OFF'));
      await expect(service.pair({})).rejects.toMatchObject(
        refused('CONNECTIONS_OFF'),
      );
    }
  });

  it('shows members where the app is, and never a secret', async () => {
    const shown = await setup().service.connections(OWNER);
    expect(shown).toEqual({
      enabled: true,
      baseUrl: 'https://copia.example',
      links: [
        {
          id: link.id,
          host: 'chores.example',
          draftAccountId: 'card',
          createdAt: link.createdAt,
          failing: false,
        },
      ],
    });
  });

  it('only an owner changes anything', async () => {
    const { service } = setup();
    const member = { ...OWNER, userId: 'member' };
    for (const attempt of [
      service.createPairingCode(member, 'card'),
      service.connect(member, { url: '', code: '', draftAccountId: 'card' }),
      service.setDraftAccount(member, link.id, 'card'),
      service.disconnect(member, link.id),
    ])
      await expect(attempt).rejects.toMatchObject(refused('FORBIDDEN'));
  });

  it('stores only the hash of a code, for ten minutes', async () => {
    const { service, repo } = setup();
    const { code, expiresAt } = await service.createPairingCode(OWNER, 'card');
    expect(repo.saveCode).toHaveBeenCalledWith('hh-a', {
      codeHash: hashCode(code.replaceAll('-', '')),
      draftAccountId: 'card',
      expiresAt,
    });
    const minutes = (expiresAt.getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(9.9);
    expect(minutes).toBeLessThanOrEqual(10);
    await expect(
      service.createPairingCode(OWNER, 'not-mine'),
    ).rejects.toMatchObject(refused('ACCOUNT_NOT_FOUND'));
  });

  it('connects with a code from the other app', async () => {
    const { service, repo, peers, messaging } = setup();
    messaging.publish.mockRejectedValueOnce(new Error('broker down'));
    const connected = await service.connect(OWNER, {
      url: 'https://chores.example/',
      code: ' ABCD-EFGH ',
      draftAccountId: 'card',
    });
    expect(connected.id).toBe(link.id);
    expect(peers.post).toHaveBeenCalledWith(
      'https://chores.example/integrations/pair',
      JSON.stringify({
        code: 'ABCD-EFGH',
        callbackUrl: 'https://copia.example',
        source: 'copia',
      }),
    );
    const [, saved] = repo.createLink.mock.calls[0] as unknown as [
      string,
      { secretEncrypted: Buffer },
    ];
    expect(box.open(link.id, saved.secretEncrypted)).toBe('s'.repeat(43));
    expect(messaging.publish).toHaveBeenCalledWith(CONNECTIONS_CHANGED, {
      householdId: 'hh-a',
    });
  });

  it('explains why connecting failed', async () => {
    const { service, repo, peers } = setup();
    const attempt = (url = 'https://chores.example') =>
      service.connect(OWNER, { url, code: 'x', draftAccountId: 'card' });
    await expect(attempt('http://chores.example')).rejects.toMatchObject(
      refused('INVALID_PEER_URL'),
    );
    peers.assertPublic.mockRejectedValueOnce(new Error('private'));
    await expect(attempt()).rejects.toMatchObject(refused('INVALID_PEER_URL'));
    expect(peers.post).not.toHaveBeenCalled();
    peers.post.mockRejectedValueOnce(new Error('timeout'));
    await expect(attempt()).rejects.toMatchObject(refused('PEER_UNREACHABLE'));
    for (const answer of [
      { status: 400, body: '{"code":"PAIRING_REFUSED"}' },
      { status: 200, body: '<html>' },
      { status: 200, body: '{"linkId":"../x","secret":"short"}' },
    ]) {
      peers.post.mockResolvedValueOnce(answer);
      await expect(attempt()).rejects.toMatchObject(refused('PAIRING_REFUSED'));
    }
    repo.createLink.mockResolvedValueOnce(false); // an id we already have
    await expect(attempt()).rejects.toMatchObject(refused('PAIRING_REFUSED'));
  });

  it('changes the account and disconnects', async () => {
    const { service, repo } = setup();
    expect((await service.setDraftAccount(OWNER, link.id, 'card')).id).toBe(
      link.id,
    );
    expect(await service.disconnect(OWNER, link.id)).toBe(true);
    repo.setDraftAccount.mockResolvedValueOnce(false);
    repo.disconnect.mockResolvedValueOnce(false);
    for (const attempt of [
      service.setDraftAccount(OWNER, 'gone', 'card'),
      service.disconnect(OWNER, 'gone'),
    ])
      await expect(attempt).rejects.toMatchObject(
        refused('CONNECTION_NOT_FOUND'),
      );
    repo.links.mockResolvedValueOnce([]); // disconnected meanwhile
    await expect(
      service.setDraftAccount(OWNER, link.id, 'card'),
    ).rejects.toMatchObject(refused('CONNECTION_NOT_FOUND'));
  });
});

describe('ConnectionsService: for the other app', () => {
  const ask = {
    code: 'abcd-efgh-jkmn',
    callbackUrl: 'https://chores.example/hooks',
    source: 'household-chores',
  };

  it('answers a code with a link and a secret of its own', async () => {
    const { service, repo } = setup();
    const { linkId, secret } = await service.pair(ask);
    expect(repo.claimCode).toHaveBeenCalledWith(
      hashCode('ABCDEFGHJKMN'),
      expect.any(Date),
    );
    expect(secret).toHaveLength(43);
    expect(repo.createLink).toHaveBeenCalledWith('hh-a', {
      id: linkId,
      peerUrl: 'https://chores.example/hooks',
      secretEncrypted: expect.any(Buffer) as Buffer,
      draftAccountId: 'card',
    });
  });

  it('refuses a wrong code before it looks at the address', async () => {
    const { service, repo, peers } = setup();
    repo.claimCode.mockResolvedValueOnce(null);
    for (const body of [ask, undefined, {}, { ...ask, source: 'my-pantry' }])
      await expect(service.pair(body)).rejects.toMatchObject(
        refused('PAIRING_REFUSED'),
      );
    expect(peers.assertPublic).not.toHaveBeenCalled();
    peers.assertPublic.mockRejectedValueOnce(new Error('private'));
    await expect(service.pair(ask)).rejects.toMatchObject(
      refused('INVALID_PEER_URL'),
    );
    expect(repo.createLink).not.toHaveBeenCalled();
  });

  const event = (over: object = {}, data: object = {}) => ({
    specversion: '1',
    id: '0b9c2c4e-6d5b-4a55-9f0a-3a1d2f1f7a99',
    type: 'shopping.trip_completed',
    source: 'household-chores',
    time: '2027-01-10T16:21:00Z',
    data: {
      tripRef: 'trip-1',
      date: '2027-01-10',
      total: { amount: '184.90', currency: 'ILS' },
      ...data,
    },
    ...over,
  });
  const send = (
    service: ConnectionsService,
    content: unknown,
    { id = link.id, secret = 'secret', age = 0 } = {},
  ) => {
    const body = Buffer.from(
      typeof content === 'string' ? content : JSON.stringify(content),
    );
    const timestamp = String(Math.floor(Date.now() / 1000) - age);
    return service.receive(
      id,
      { timestamp, signature: sign(secret, timestamp, body) },
      body,
    );
  };

  it('turns a shopping trip into a draft expense', async () => {
    const { service, ledger } = setup();
    await send(service, event());
    expect(ledger.createDraft).toHaveBeenCalledExactlyOnceWith(
      { householdId: 'hh-a' },
      {
        accountId: 'card',
        date: '2027-01-10',
        amount: -184.9,
        currency: 'ILS',
        description: '',
        key: 'draft:link-0001:trip-1',
      },
    );
  });

  it('refuses in one way whatever it cannot trust, and does nothing', async () => {
    const { service, ledger, repo } = setup();
    for (const attempt of [
      send(service, event(), { secret: 'guess' }),
      send(service, event(), { age: 301 }),
      send(service, event(), { id: 'link-9999' }),
      service.receive(link.id, {}, Buffer.from('{}')),
    ])
      await expect(attempt).rejects.toMatchObject(refused('INVALID_SIGNATURE'));
    expect(repo.receive).not.toHaveBeenCalled();
    expect(ledger.createDraft).not.toHaveBeenCalled();
  });

  it('refuses what is signed but makes no sense', async () => {
    const { service, repo } = setup();
    for (const content of [
      'not json',
      event({ id: 'x' }),
      event({}, { total: { amount: 184.9, currency: 'ILS' } }),
    ])
      await expect(send(service, content)).rejects.toMatchObject(
        refused('INVALID_EVENT'),
      );
    expect(repo.receive).not.toHaveBeenCalled();
  });

  it('accepts and ignores what it has no use for', async () => {
    const { service, ledger, repo, accounts } = setup();
    await send(service, event({ type: 'shopping.something_new' }));
    await send(service, event({ specversion: '2' }));
    await send(service, event({ source: 'my-pantry' }));
    expect(repo.receive).not.toHaveBeenCalled();
    repo.receive.mockResolvedValueOnce(false); // a repeat
    await send(service, event());
    await send(
      service,
      event({}, { total: { amount: '5.00', currency: 'USD' } }),
    );
    await send(
      service,
      event({}, { total: { amount: '0.00', currency: 'ILS' } }),
    );
    accounts.list.mockResolvedValueOnce([]);
    await send(service, event());
    expect(ledger.createDraft).not.toHaveBeenCalled();
  });

  it('uses the oldest account when the chosen one is gone', async () => {
    const { service, ledger, accounts } = setup();
    accounts.list.mockResolvedValueOnce([{ id: 'bank', currency: 'ILS' }]);
    await send(service, event({}, { store: 'Demo Market' }));
    expect(ledger.createDraft).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        accountId: 'bank',
        description: 'Demo Market',
      }),
    );
  });
});

describe('DeliveryService', () => {
  const outgoing = (over = {}) => ({
    id: 'e1',
    linkId: link.id,
    peerUrl: link.peerUrl,
    secretEncrypted: link.secretEncrypted,
    type: 'finance.bill_due',
    data: { billRef: 'o1' },
    attempts: 1,
    createdAt: new Date(),
    ...over,
  });

  it('puts news about bills in the outbox, unless it was disconnected', async () => {
    const { delivery, repo } = setup();
    expect(await delivery.syncBills({ householdId: 'hh-a' })).toBe(1);
    expect(repo.enqueue).toHaveBeenCalledExactlyOnceWith(
      'hh-a',
      link.id,
      'finance.bill_due',
      [
        expect.objectContaining({
          billRef: 'o1',
          status: 'due',
          expected: { amount: '310.00', currency: 'ILS' },
        }),
      ],
    );
    repo.lockLink.mockResolvedValueOnce(null);
    expect(await delivery.syncBills({ householdId: 'hh-a' })).toBe(0);
    await delivery.syncAll();
    expect(repo.prune).toHaveBeenCalledOnce();
  });

  it('signs what it sends, and remembers that it arrived', async () => {
    const { delivery, repo, peers } = setup();
    repo.claimDue.mockResolvedValueOnce([outgoing()]);
    peers.post.mockResolvedValueOnce({ status: 202, body: '' });
    expect(await delivery.deliverDue()).toBe(1);
    const [url, body, headers] = peers.post.mock.calls[0] as unknown as [
      string,
      string,
      Record<string, string>,
    ];
    expect(url).toBe('https://chores.example/integrations/events/link-0001');
    expect(JSON.parse(body)).toMatchObject({
      specversion: '1',
      id: 'e1',
      type: 'finance.bill_due',
      source: 'copia',
      data: { billRef: 'o1' },
    });
    expect(headers['x-hh-signature']).toBe(
      sign('secret', headers['x-hh-timestamp']!, body),
    );
    expect(repo.settle).toHaveBeenCalledWith('e1', {
      deliveredAt: expect.any(Date) as Date,
    });
  });

  it('tries again later, and gives up after a day', async () => {
    const { delivery, repo, peers } = setup();
    const now = Date.now();
    repo.claimDue.mockResolvedValueOnce([
      outgoing(),
      outgoing({ id: 'e2' }),
      outgoing({ id: 'e3', createdAt: new Date(now - GIVE_UP_MS) }),
    ]);
    peers.post
      .mockResolvedValueOnce({ status: 503, body: '' })
      .mockRejectedValue(new Error('no route'));
    expect(await delivery.deliverDue(now)).toBe(0);
    const later = { nextAttemptAt: expect.any(Date) as Date };
    expect(repo.settle.mock.calls).toEqual([
      ['e1', later],
      ['e2', later],
      ['e3', { deadAt: new Date(now) }],
    ]);
  });

  it('waits longer each time, up to an hour, never in step', () => {
    expect(retryDelay(1, 1)).toBe(30_000);
    expect(retryDelay(1, 0)).toBe(15_000);
    expect(retryDelay(4, 1)).toBe(240_000);
    expect(retryDelay(30, 1)).toBe(3_600_000);
  });
});

describe('ConnectionsWorker', () => {
  afterEach(() => vi.useRealTimers());
  const worker = (enabled: boolean, intervalMs: number) => {
    const delivery = {
      enabled,
      syncBills: vi.fn(async () => 1),
      syncAll: vi.fn(async () => {}),
      deliverDue: vi.fn(async () => 0),
    };
    const consume = vi.fn();
    const w = new ConnectionsWorker(
      { consume } as unknown as MessagingService,
      delivery as unknown as DeliveryService,
      { databaseUrl: 'x', intervalMs },
    );
    return { w, delivery, consume };
  };

  it('does nothing without a key', async () => {
    const { w, consume, delivery } = worker(false, 1000);
    await w.onApplicationBootstrap();
    expect(consume).not.toHaveBeenCalled();
    expect(delivery.deliverDue).not.toHaveBeenCalled();
    w.onModuleDestroy();
  });

  it('reacts to bills and new connections, and sends at once', async () => {
    const { w, consume, delivery } = worker(true, 0);
    await w.onApplicationBootstrap();
    const [queue, handle] = consume.mock.calls[0] as [
      { bindings: string[] },
      (payload: unknown) => Promise<void>,
    ];
    expect(queue.bindings).toEqual([BILLS_CHANGED, CONNECTIONS_CHANGED]);
    await handle({ householdId: 'hh-a' });
    expect(delivery.deliverDue).toHaveBeenCalledOnce();
    delivery.syncBills.mockResolvedValueOnce(0);
    await handle({ householdId: 'hh-a' });
    expect(delivery.deliverDue).toHaveBeenCalledOnce();
    await expect(handle({})).rejects.toThrow('Malformed');
  });

  it('looks at the outbox on a timer, everything once an hour, one run at a time', async () => {
    vi.useFakeTimers();
    const { w, delivery } = worker(true, 60_000);
    let finish = () => {};
    delivery.deliverDue
      .mockRejectedValueOnce(new Error('db'))
      .mockImplementationOnce(
        () => new Promise((ok) => (finish = () => ok(0))),
      );
    await w.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(delivery.deliverDue).toHaveBeenCalledTimes(2); // the second is still running
    finish();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(delivery.syncAll).toHaveBeenCalledTimes(2);
    w.onModuleDestroy();
    const calls = delivery.deliverDue.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(delivery.deliverDue).toHaveBeenCalledTimes(calls);
  });
});

describe('surface', () => {
  it('has no householdId argument, and shows no secret', async () => {
    const app = await NestFactory.createApplicationContext(
      GraphQLSchemaBuilderModule,
      { logger: false },
    );
    const sdl = printSchema(
      await app.get(GraphQLSchemaFactory).create([ConnectionsResolver]),
    );
    await app.close();
    expect(sdl).toContain('connections: Connections!');
    expect(sdl.toLowerCase()).not.toMatch(/householdid|secret|peerurl/);
  });

  it('passes the tenant from the context', async () => {
    const service = {
      connections: vi.fn(),
      createPairingCode: vi.fn(),
      connect: vi.fn(),
      setDraftAccount: vi.fn(),
      disconnect: vi.fn(),
    };
    const r = new ConnectionsResolver(service as unknown as ConnectionsService);
    const input = { url: 'u', code: 'c', draftAccountId: 'card' };
    void r.connections(OWNER);
    void r.createPairingCode(OWNER, 'card');
    void r.connectApp(OWNER, input);
    void r.setConnectionAccount(OWNER, 'l', 'card');
    void r.disconnectApp(OWNER, 'l');
    expect(service.connections).toHaveBeenCalledWith(OWNER);
    expect(service.createPairingCode).toHaveBeenCalledWith(OWNER, 'card');
    expect(service.connect).toHaveBeenCalledWith(OWNER, input);
    expect(service.setDraftAccount).toHaveBeenCalledWith(OWNER, 'l', 'card');
    expect(service.disconnect).toHaveBeenCalledWith(OWNER, 'l');
  });

  it('hands the raw body to the check, or nothing at all', async () => {
    const service = { pair: vi.fn(), receive: vi.fn(async () => {}) };
    const c = new IntegrationsController(
      service as unknown as ConnectionsService,
    );
    void c.pair({ code: 'x' });
    expect(service.pair).toHaveBeenCalledWith({ code: 'x' });
    const rawBody = Buffer.from('{}');
    await c.event('l', '1', 'v1=x', { rawBody });
    await c.event('l', undefined, undefined, {});
    expect(service.receive.mock.calls).toEqual([
      ['l', { timestamp: '1', signature: 'v1=x' }, rawBody],
      ['l', { timestamp: undefined, signature: undefined }, Buffer.alloc(0)],
    ]);
  });

  it.each([
    [error('INVALID_SIGNATURE'), 401, 'INVALID_SIGNATURE'],
    [error('CONNECTIONS_OFF'), 404, 'CONNECTIONS_OFF'],
    [error('PAIRING_REFUSED'), 400, 'PAIRING_REFUSED'],
  ])('answers %s with %d', (thrown, status, code) => {
    const json = vi.fn();
    const res = { status: vi.fn(() => ({ json })) };
    new IntegrationsExceptionFilter().catch(thrown, {
      switchToHttp: () => ({ getResponse: () => res }),
    } as never);
    expect(res.status).toHaveBeenCalledWith(status);
    expect(json).toHaveBeenCalledWith({ code });
  });

  it('registers for the API and for the worker', () => {
    const useFactory = () => ({ databaseUrl: 'x', intervalMs: 0 });
    expect(ConnectionsModule.registerAsync({ useFactory }).exports).toContain(
      ConnectionsService,
    );
    expect(
      ConnectionsWorkerModule.registerAsync({ useFactory }).exports,
    ).toContain(DeliveryService);
  });
});
