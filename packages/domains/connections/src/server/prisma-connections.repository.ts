import { clientFor, inTransaction, Prisma, type PrismaClient } from '@hl/db';
import type { OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { BillDue } from '../shared/index.js';
import {
  ConnectionsRepository,
  type LinkView,
  type NewLink,
  type OutgoingEvent,
  type SealedLink,
} from './connections.repository.js';

const FAILING_ATTEMPTS = 3;
const FAILING_DAYS = 7;

const linkSelect = {
  id: true,
  householdId: true,
  peerUrl: true,
  draftAccountId: true,
  createdAt: true,
} as const;

// Covered by apps/api's connections.int.test.ts (real Postgres), not by the unit run.
export class PrismaConnectionsRepository
  extends ConnectionsRepository
  implements OnModuleDestroy
{
  constructor(private readonly db: PrismaClient) {
    super();
  }

  private get client() {
    return clientFor(this.db);
  }

  onModuleDestroy() {
    return this.db.$disconnect();
  }

  transaction<T>(fn: () => Promise<T>): Promise<T> {
    return inTransaction(this.db, fn);
  }

  async links(householdId: string) {
    const rows = await this.client.connectionLink.findMany({
      where: { householdId, disconnectedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        ...linkSelect,
        outbox: {
          where: {
            deliveredAt: null,
            OR: [
              { deadAt: null, attempts: { gte: FAILING_ATTEMPTS } },
              {
                deadAt: {
                  gt: new Date(Date.now() - FAILING_DAYS * 86_400_000),
                },
              },
            ],
          },
          select: { id: true },
          take: 1,
        },
      },
    });
    return rows.map(({ outbox, ...link }) => ({
      ...link,
      failing: outbox.length > 0,
    }));
  }

  findLink(id: string): Promise<SealedLink | null> {
    return this.client.connectionLink.findFirst({
      where: { id, disconnectedAt: null },
      select: { ...linkSelect, secretEncrypted: true },
    });
  }

  async lockLink(householdId: string, id: string): Promise<LinkView | null> {
    await this.client
      .$queryRaw`SELECT 1 FROM "ConnectionLink" WHERE "id" = ${id} FOR UPDATE`;
    return this.client.connectionLink.findFirst({
      where: { id, householdId, disconnectedAt: null },
      select: linkSelect,
    });
  }

  createLink(householdId: string, link: NewLink): Promise<boolean> {
    return this.transaction(async () => {
      const { count } = await this.client.connectionLink.createMany({
        data: [
          {
            ...link,
            householdId,
            secretEncrypted: new Uint8Array(link.secretEncrypted),
          },
        ],
        skipDuplicates: true,
      });
      if (count === 0) return false;
      const earlier = await this.client.connectionLink.findMany({
        where: {
          householdId,
          peerUrl: link.peerUrl,
          disconnectedAt: null,
          id: { not: link.id },
        },
        select: { id: true },
      });
      for (const { id } of earlier) await this.disconnect(householdId, id);
      return true;
    });
  }

  async setDraftAccount(
    householdId: string,
    id: string,
    draftAccountId: string,
  ): Promise<boolean> {
    const { count } = await this.client.connectionLink.updateMany({
      where: { id, householdId, disconnectedAt: null },
      data: { draftAccountId },
    });
    return count > 0;
  }

  disconnect(householdId: string, id: string): Promise<boolean> {
    return this.transaction(async () => {
      const { count } = await this.client.connectionLink.updateMany({
        where: { id, householdId, disconnectedAt: null },
        data: { disconnectedAt: new Date(), secretEncrypted: new Uint8Array() },
      });
      if (count > 0)
        await this.client.outboxEvent.deleteMany({
          where: { linkId: id, deliveredAt: null },
        });
      return count > 0;
    });
  }

  async saveCode(
    householdId: string,
    code: { codeHash: string; draftAccountId: string; expiresAt: Date },
  ): Promise<void> {
    await this.transaction(async () => {
      await this.client.pairingCode.deleteMany({ where: { householdId } });
      await this.client.pairingCode.create({ data: { ...code, householdId } });
    });
  }

  async claimCode(codeHash: string, now: Date) {
    const [code] = await this.client.$queryRaw<
      { householdId: string; draftAccountId: string | null }[]
    >`
      DELETE FROM "PairingCode"
      WHERE "codeHash" = ${codeHash} AND "expiresAt" > ${now}
      RETURNING "householdId", "draftAccountId"`;
    return code ?? null;
  }

  async receive(
    householdId: string,
    linkId: string,
    eventId: string,
  ): Promise<boolean> {
    const { count } = await this.client.inboxEvent.createMany({
      data: [{ householdId, linkId, eventId }],
      skipDuplicates: true,
    });
    return count > 0;
  }

  async connectedHouseholds(): Promise<string[]> {
    const rows = await this.client.connectionLink.findMany({
      where: { disconnectedAt: null },
      distinct: ['householdId'],
      select: { householdId: true },
    });
    return rows.map((r) => r.householdId);
  }

  async told(householdId: string, linkId: string): Promise<BillDue[]> {
    const rows = await this.client.$queryRaw<{ data: BillDue }[]>`
      SELECT DISTINCT ON ("subject") "data" FROM "OutboxEvent"
      WHERE "householdId" = ${householdId} AND "linkId" = ${linkId}
      ORDER BY "subject", "createdAt" DESC, "id" DESC`;
    return rows.map((r) => r.data);
  }

  async enqueue(
    householdId: string,
    linkId: string,
    type: string,
    events: BillDue[],
  ): Promise<void> {
    await this.client.outboxEvent.deleteMany({
      where: {
        householdId,
        linkId,
        subject: { in: events.map((e) => e.billRef) },
        deliveredAt: null,
        deadAt: null,
      },
    });
    await this.client.outboxEvent.createMany({
      data: events.map((e) => ({
        id: randomUUID(),
        householdId,
        linkId,
        type,
        subject: e.billRef,
        data: e as unknown as Prisma.InputJsonObject,
      })),
    });
  }

  claimDue(
    now: Date,
    leaseUntil: Date,
    take: number,
  ): Promise<OutgoingEvent[]> {
    return this.client.$queryRaw<OutgoingEvent[]>`
      UPDATE "OutboxEvent" e
      SET "attempts" = e."attempts" + 1, "nextAttemptAt" = ${leaseUntil}
      FROM "ConnectionLink" l
      WHERE l."id" = e."linkId" AND l."disconnectedAt" IS NULL AND e."id" IN (
        SELECT "id" FROM "OutboxEvent"
        WHERE "deliveredAt" IS NULL AND "deadAt" IS NULL AND "nextAttemptAt" <= ${now}
        ORDER BY "createdAt", "id" LIMIT ${take} FOR UPDATE SKIP LOCKED
      )
      RETURNING e."id", e."linkId", l."peerUrl", l."secretEncrypted", e."type", e."data",
                e."attempts", e."createdAt"`;
  }

  async settle(
    eventId: string,
    result: { deliveredAt: Date } | { nextAttemptAt: Date } | { deadAt: Date },
  ): Promise<void> {
    // updateMany: it may have been replaced or disconnected while it was on its way.
    await this.client.outboxEvent.updateMany({
      where: { id: eventId },
      data: result,
    });
  }

  async prune(sentBefore: Date, receivedBefore: Date): Promise<void> {
    await this.client.outboxEvent.deleteMany({
      where: { createdAt: { lt: sentBefore } },
    });
    await this.client.inboxEvent.deleteMany({
      where: { receivedAt: { lt: receivedBefore } },
    });
  }
}
