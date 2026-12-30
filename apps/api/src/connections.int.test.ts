// Two apps that never trust each other's word: the real endpoints and Postgres, with a stand-in for
// the other app that sees exactly what would go over the wire.
import 'reflect-metadata';
import { AccountsModule, AccountsService } from '@hl/accounts/server';
import { BillsModule, BillsService } from '@hl/bills/server';
import {
  ConnectionsModule,
  ConnectionsService,
  ConnectionsWorker,
  ConnectionsWorkerModule,
  DeliveryService,
  GIVE_UP_MS,
  PeerClient,
  sign,
} from '@hl/connections/server';
import { createPrismaClient, type PrismaClient } from '@hl/db';
import { IdentityService, type AuthTenant } from '@hl/identity/server';
import { InsightsModule, InsightsService } from '@hl/insights/server';
import { LedgerModule, LedgerService } from '@hl/ledger/server';
import { MessagingService } from '@hl/messaging/server';
import { RealtimeService } from '@hl/realtime/server';
import { Global, Module, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const A = { householdId: 'hh-a', userId: 'u-a' } as AuthTenant;
const B = { householdId: 'hh-b', userId: 'u-b' } as AuthTenant;
const KEY = randomBytes(32).toString('base64');

@Global()
@Module({
  providers: [
    {
      provide: MessagingService,
      useValue: { publish: async () => {}, consume: async () => {} },
    },
    { provide: RealtimeService, useValue: {} },
    { provide: IdentityService, useValue: { requireOwner: async () => {} } },
  ],
  exports: [MessagingService, RealtimeService, IdentityService],
})
class Stubs {}

interface Sent {
  url: string;
  body: string;
  headers: Record<string, string>;
}

describe('connections (real Postgres, real endpoints)', () => {
  let pg: StartedPostgreSqlContainer;
  let db: PrismaClient;
  let app: INestApplication;
  let host: string;
  let service: ConnectionsService;
  let delivery: DeliveryService;
  let ledger: LedgerService;
  let bills: BillsService;
  let insights: InsightsService;
  const account: Record<string, string> = {};

  // The other app: what it was sent, and what it answers.
  const sent: Sent[] = [];
  let answer: () => { status: number; body: string };
  const peer: PeerClient = {
    assertPublic: async () => {},
    post: async (url, body, headers = {}) => {
      sent.push({ url, body, headers });
      return answer();
    },
  };

  beforeAll(async () => {
    pg = await new PostgreSqlContainer('postgres:18-alpine').start();
    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: new URL('../../../packages/db', import.meta.url),
      env: { ...process.env, DATABASE_URL: pg.getConnectionUri() },
      stdio: 'pipe',
    });
    const databaseUrl = pg.getConnectionUri();
    db = createPrismaClient(databaseUrl);
    const opts = { useFactory: () => ({ databaseUrl }) };
    const accountsM = AccountsModule.registerAsync(opts);
    const ledgerM = LedgerModule.registerAsync({
      imports: [accountsM],
      ...opts,
    });
    const billsM = BillsModule.registerAsync({ imports: [ledgerM], ...opts });
    const module = await Test.createTestingModule({
      imports: [
        Stubs,
        accountsM,
        ledgerM,
        billsM,
        InsightsModule.register({ imports: [ledgerM] }),
        ConnectionsModule.registerAsync({
          imports: [accountsM, ledgerM],
          useFactory: () => ({
            databaseUrl,
            key: KEY,
            publicUrl: 'https://copia.example',
          }),
        }),
        ConnectionsWorkerModule.registerAsync({
          imports: [accountsM, billsM],
          useFactory: () => ({ databaseUrl, key: KEY, intervalMs: 0 }),
        }),
      ],
    })
      .overrideProvider(PeerClient)
      .useValue(peer)
      .overrideProvider(ConnectionsWorker)
      .useValue({})
      .compile();
    app = module.createNestApplication({ logger: false, rawBody: true });
    await app.listen(0, '127.0.0.1');
    host = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    service = app.get(ConnectionsService);
    delivery = app.get(DeliveryService);
    ledger = app.get(LedgerService);
    bills = app.get(BillsService);
    insights = app.get(InsightsService);
    for (const t of [A, B])
      account[t.householdId] = (
        await app
          .get(AccountsService)
          .create(t, { name: 'Card', type: 'card', currency: 'ILS' })
      ).id;
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    await db?.$disconnect();
    await pg?.stop();
  });
  beforeEach(() => {
    sent.length = 0;
    answer = () => ({ status: 202, body: '' });
  });

  const post = (path: string, body: string, headers = {}) =>
    fetch(`${host}/integrations/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body,
    });
  /** Like the other app: with the code an owner read out. */
  const pair = async (
    t: AuthTenant,
    callbackUrl = 'https://chores.example',
  ) => {
    const { code } = await service.createPairingCode(
      t,
      account[t.householdId]!,
    );
    const res = await post('pair', JSON.stringify({ code, callbackUrl }));
    expect(res.status).toBe(200);
    return {
      code,
      ...((await res.json()) as { linkId: string; secret: string }),
    };
  };
  const trip = (n: number, over = {}) => ({
    specversion: '1',
    id: randomUUID(),
    type: 'shopping.trip_completed',
    source: 'household-chores',
    time: new Date().toISOString(),
    data: {
      tripRef: `trip-${n}`,
      date: '2027-01-10',
      store: 'חנות לדוגמה',
      total: { amount: `${n}.90`, currency: 'ILS' },
    },
    ...over,
  });
  const send = async (
    link: { linkId: string; secret: string },
    event: unknown,
    { age = 0, tamper = (s: string) => s } = {},
  ) => {
    const body = JSON.stringify(event);
    const timestamp = String(Math.floor(Date.now() / 1000) - age);
    const res = await post(`events/${link.linkId}`, tamper(body), {
      'x-hh-timestamp': timestamp,
      'x-hh-signature': sign(link.secret, timestamp, body),
    });
    return res.status;
  };
  const rows = (t: AuthTenant, n: number) =>
    db.transaction.findMany({
      where: { householdId: t.householdId, amount: `-${n}.90` },
      select: { origin: true, description: true, categoryId: true },
    });

  it('a code works once and only in time; the secret is unreadable in the database', async () => {
    const { code, linkId, secret } = await pair(A);
    const again = await post(
      'pair',
      JSON.stringify({ code, callbackUrl: 'https://other.example' }),
    );
    expect([again.status, await again.json()]).toEqual([
      400,
      { code: 'PAIRING_REFUSED' },
    ]);
    const stored = await db.connectionLink.findUniqueOrThrow({
      where: { id: linkId },
    });
    expect(
      Buffer.from(stored.secretEncrypted).toString('latin1'),
    ).not.toContain(secret);
    expect(JSON.stringify(await db.pairingCode.findMany())).not.toContain(code);

    // two at the same moment: one link
    const next = await service.createPairingCode(A, account['hh-a']!);
    const both = await Promise.all(
      [1, 2].map(() =>
        post(
          'pair',
          JSON.stringify({ code: next.code, callbackUrl: 'https://c.example' }),
        ),
      ),
    );
    expect(both.map((r) => r.status).sort()).toEqual([200, 400]);

    const late = await service.createPairingCode(A, account['hh-a']!);
    await db.pairingCode.updateMany({ data: { expiresAt: new Date() } });
    expect(
      (
        await post(
          'pair',
          JSON.stringify({ code: late.code, callbackUrl: 'https://c.example' }),
        )
      ).status,
    ).toBe(400);
  });

  it('connecting the same app again replaces the link before', async () => {
    const first = await pair(B, 'https://twice.example');
    const second = await pair(B, 'https://twice.example/');
    expect((await service.connections(B)).links.map((l) => l.id)).toEqual([
      second.linkId,
    ]);
    expect(await send(first, trip(1))).toBe(401);
    expect(await rows(B, 1)).toEqual([]);
  });

  it('a trip and its bank row leave exactly one expense, in either order', async () => {
    const link = await pair(A);
    const bank = (n: number) =>
      ledger.insertMany(A, [
        {
          accountId: account['hh-a']!,
          date: '2027-01-12',
          amount: -(n + 0.9),
          currency: 'ILS',
          description: `BANK ${n}`,
          dedupeKey: `bank-${n}`,
        },
      ]);
    expect(await send(link, trip(100))).toBe(202);
    expect(await rows(A, 100)).toMatchObject([
      { origin: 'draft', description: 'חנות לדוגמה' },
    ]);
    // not counted while it waits
    expect((await insights.monthSummary(A, '2027-01')).expense).toBe(0);
    await bank(100);
    expect(await rows(A, 100)).toMatchObject([
      { origin: 'import', description: 'BANK 100' },
    ]);
    await bank(101);
    expect(await send(link, trip(101))).toBe(202);
    expect(await rows(A, 101)).toMatchObject([{ origin: 'import' }]);
    expect((await insights.monthSummary(A, '2027-01')).expense).toBe(202.8);
    expect(await ledger.drafts(A)).toEqual([]);
  });

  it('a repeat, a bad signature, an old one or a changed body has no effect', async () => {
    const link = await pair(A);
    const other = await pair(B);
    const event = trip(200);
    expect(await send({ ...link, secret: 'x'.repeat(43) }, event)).toBe(401);
    expect(await send({ ...link, secret: other.secret }, event)).toBe(401);
    expect(await send(link, event, { age: 6 * 60 })).toBe(401);
    expect(
      await send(link, event, { tamper: (s) => s.replace('200.90', '900.90') }),
    ).toBe(401);
    expect((await post(`events/${link.linkId}`, '{}')).status).toBe(401);
    expect(await rows(A, 200)).toEqual([]);

    expect(
      await Promise.all([1, 2, 3, 4].map(() => send(link, event))),
    ).toEqual([202, 202, 202, 202]);
    expect(await rows(A, 200)).toHaveLength(1);
    // the person removes it; the same event again does not bring it back
    await ledger.deleteTransaction(A, (await ledger.drafts(A))[0]!.id);
    expect(await send(link, event)).toBe(202);
    expect(await rows(A, 200)).toEqual([]);
    expect(await rows(B, 200)).toEqual([]);
  });

  it('a type it does not know is accepted and ignored; nonsense is refused', async () => {
    const link = await pair(A);
    expect(await send(link, trip(300, { type: 'pantry.item_low' }))).toBe(202);
    expect(await send(link, trip(300, { data: {} }))).toBe(400);
    expect(await rows(A, 300)).toEqual([]);
  });

  describe('bills', () => {
    const day = (n: number) =>
      new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const bill = (name: string) =>
      bills.create(A, {
        name,
        expectedAmount: 310,
        startsOn: day(5),
        everyMonths: 12,
      });
    const told = () =>
      sent.map(({ body }) => {
        const { data } = JSON.parse(body) as {
          data: { name: string; status: string };
        };
        return `${data.name} ${data.status}`;
      });
    const sync = async () => {
      await delivery.syncBills(A);
      return delivery.deliverDue();
    };
    beforeEach(async () => {
      for (const l of (await service.connections(A)).links)
        await service.disconnect(A, l.id);
      for (const b of await bills.list(A)) await bills.delete(A, b.id);
    });

    it('tells the other app when one is due, paid, skipped or gone, once each', async () => {
      const link = await pair(A);
      const power = await bill('Power');
      await bill('Water');
      expect(await sync()).toBe(2);
      expect(told().sort()).toEqual(['Power due', 'Water due']);
      const { url, body, headers } = sent[0]!;
      expect(url).toBe(
        `https://chores.example/integrations/events/${link.linkId}`,
      );
      expect(headers['x-hh-signature']).toBe(
        sign(link.secret, headers['x-hh-timestamp']!, body),
      );
      expect(JSON.parse(body)).toMatchObject({
        source: 'copia',
        type: 'finance.bill_due',
        data: {
          dueDate: day(5),
          expected: { amount: '310.00', currency: 'ILS' },
        },
      });
      expect(await sync()).toBe(0);

      sent.length = 0;
      const all = await bills.occurrences(A, day(0), day(10));
      const water = all.find((o) => o.bill.name === 'Water')!;
      await bills.match(A, water.id, null);
      await bills.delete(A, power.id);
      await sync();
      expect(told().sort()).toEqual(['Power cancelled', 'Water paid']);
      sent.length = 0;
      await bills.reopen(A, water.id);
      await sync();
      expect(told()).toEqual(['Water due']);
    });

    it('keeps trying while the app is away, sends only the latest, and gives up after a day', async () => {
      await pair(A);
      await bill('Rent');
      answer = () => ({ status: 500, body: '' });
      expect(await sync()).toBe(0);
      expect(await delivery.deliverDue()).toBe(0);
      expect(sent).toHaveLength(1); // not again before its time

      // paid while the other app was away: "due" is not news any more
      const [due] = await bills.occurrences(A, day(0), day(10));
      await bills.match(A, due!.id, null);
      sent.length = 0;
      answer = () => ({ status: 202, body: '' });
      expect(await sync()).toBe(1);
      expect(told()).toEqual(['Rent paid']);

      await bill('Phone');
      answer = () => {
        throw new Error('no route');
      };
      await sync();
      expect((await service.connections(A)).links[0]!.failing).toBe(false);
      await delivery.deliverDue(Date.now() + GIVE_UP_MS);
      expect((await service.connections(A)).links[0]!.failing).toBe(true);
      sent.length = 0;
      await delivery.deliverDue(Date.now() + 2 * GIVE_UP_MS);
      expect(sent).toEqual([]);
    });

    it('two workers do not send the same event', async () => {
      await pair(A);
      for (let i = 0; i < 30; i++) await bill(`Bill ${i}`);
      await Promise.all([delivery.syncBills(A), delivery.syncBills(A)]);
      await Promise.all([delivery.deliverDue(), delivery.deliverDue()]);
      expect(sent).toHaveLength(30);
    });

    it('disconnecting stops both directions at once and forgets the secret', async () => {
      const link = await pair(A);
      await bill('Internet');
      await delivery.syncBills(A);
      await expect(service.disconnect(B, link.linkId)).rejects.toMatchObject({
        extensions: { code: 'CONNECTION_NOT_FOUND' },
      });
      await service.disconnect(A, link.linkId);
      expect(await delivery.deliverDue()).toBe(0);
      expect(await sync()).toBe(0);
      expect(await send(link, trip(400))).toBe(401);
      expect(sent).toEqual([]);
      const { secretEncrypted } = await db.connectionLink.findUniqueOrThrow({
        where: { id: link.linkId },
      });
      expect(secretEncrypted).toHaveLength(0);
    });

    it('forgets old events, but not what still matters', async () => {
      const link = await pair(A);
      await bill('Gas');
      await sync();
      await send(link, trip(500));
      const count = async () => [
        await db.outboxEvent.count({ where: { linkId: link.linkId } }),
        await db.inboxEvent.count({ where: { linkId: link.linkId } }),
      ];
      await delivery.syncAll();
      expect(await count()).toEqual([1, 1]);
      await delivery.syncAll(Date.now() + 121 * 86_400_000);
      expect(await count()).toEqual([0, 0]);
    });
  });

  it('connects the other way round, with a code from the other app', async () => {
    const theirs = { linkId: `chores-${randomUUID()}`, secret: 's'.repeat(43) };
    answer = () => ({ status: 200, body: JSON.stringify(theirs) });
    const connected = await service.connect(B, {
      url: 'https://chores.example/api',
      code: 'AAAA-BBBB',
      draftAccountId: account['hh-b']!,
    });
    expect(connected).toMatchObject({ id: theirs.linkId, failing: false });
    expect(await send(theirs, trip(600))).toBe(202);
    expect(await rows(B, 600)).toHaveLength(1);
    // the other app cannot hand out an id that is already in use here
    await expect(
      service.connect(A, {
        url: 'https://evil.example',
        code: 'x',
        draftAccountId: account['hh-a']!,
      }),
    ).rejects.toMatchObject({ extensions: { code: 'PAIRING_REFUSED' } });
  });
});
