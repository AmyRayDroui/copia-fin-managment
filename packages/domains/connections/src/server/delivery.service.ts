import { AccountsService } from '@hl/accounts/server';
import { shiftDays } from '@hl/bills';
import { BillsService } from '@hl/bills/server';
import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  AHEAD_DAYS,
  BACK_DAYS,
  BILL_DUE,
  billNews,
  SOURCE,
  SPEC_VERSION,
} from '../shared/index.js';
import {
  ConnectionsRepository,
  type OutgoingEvent,
} from './connections.repository.js';
import { sign, SecretBox } from './crypto.js';
import { PeerClient } from './peer-client.js';

/** After this long an event is given up. */
export const GIVE_UP_MS = 24 * 3_600_000;
const FIRST_RETRY_MS = 30_000;
const MAX_RETRY_MS = 3_600_000;
/** Longer than an attempt can take: a worker that dies halfway only delays it this much. */
const LEASE_MS = 60_000;
const BATCH = 20;
/** Longer than a due date can matter (`AHEAD_DAYS` + `BACK_DAYS`), or it would be sent again. */
const KEEP_SENT_MS = 120 * 86_400_000;
/** Longer than the other app retries. */
const KEEP_RECEIVED_MS = 30 * 86_400_000;

/** Doubles each time, up to an hour, and a random part of it so that retries spread out. */
export const retryDelay = (attempts: number, random = Math.random()): number =>
  Math.min(FIRST_RETRY_MS * 2 ** (attempts - 1), MAX_RETRY_MS) *
  (0.5 + random / 2);

export interface DeliveryOptions {
  key?: string | undefined;
}
export const DELIVERY_OPTIONS = Symbol('DELIVERY_OPTIONS');

/** Tells connected apps about bills. Runs in the worker. */
@Injectable()
export class DeliveryService {
  private readonly log = new Logger(DeliveryService.name);
  private readonly box: SecretBox | undefined;

  constructor(
    @Inject(ConnectionsRepository) private readonly repo: ConnectionsRepository,
    @Inject(BillsService) private readonly bills: BillsService,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(PeerClient) private readonly peers: PeerClient,
    @Inject(DELIVERY_OPTIONS) opts: DeliveryOptions,
  ) {
    this.box = opts.key ? new SecretBox(opts.key) : undefined;
  }

  get enabled(): boolean {
    return this.box !== undefined;
  }

  /** Puts what the household's apps do not know yet in the outbox. Returns how many events. */
  async syncBills(tenant: TenantContext): Promise<number> {
    let total = 0;
    for (const { id } of await this.repo.links(tenant.householdId))
      total += await this.repo.transaction(async () => {
        // Locked first, so that two of these cannot both send, or the older one win.
        if (!(await this.repo.lockLink(tenant.householdId, id))) return 0;
        const today = new Date().toISOString().slice(0, 10);
        const [occurrences, told, [account]] = await Promise.all([
          this.bills.occurrences(
            tenant,
            shiftDays(today, -BACK_DAYS),
            shiftDays(today, AHEAD_DAYS),
          ),
          this.repo.told(tenant.householdId, id),
          this.accounts.list(tenant),
        ]);
        const news = billNews(occurrences, told, today, account?.currency);
        if (news.length > 0)
          await this.repo.enqueue(tenant.householdId, id, BILL_DUE, news);
        return news.length;
      });
    return total;
  }

  /** Every connected household, for what no message told us: another day, or a message that was lost. */
  async syncAll(now = Date.now()): Promise<void> {
    for (const householdId of await this.repo.connectedHouseholds())
      await this.syncBills({ householdId });
    await this.repo.prune(
      new Date(now - KEEP_SENT_MS),
      new Date(now - KEEP_RECEIVED_MS),
    );
  }

  /** Sends everything that is due. Returns how many events arrived. */
  async deliverDue(now = Date.now()): Promise<number> {
    let arrived = 0;
    for (;;) {
      const batch = await this.repo.claimDue(
        new Date(now),
        new Date(now + LEASE_MS),
        BATCH,
      );
      if (batch.length === 0) return arrived;
      const results = await Promise.all(
        batch.map((event) => this.deliver(event, now)),
      );
      arrived += results.filter(Boolean).length;
    }
  }

  private async deliver(event: OutgoingEvent, now: number): Promise<boolean> {
    const problem = await this.send(event);
    if (!problem) {
      await this.repo.settle(event.id, { deliveredAt: new Date(now) });
      return true;
    }
    const next = now + retryDelay(event.attempts);
    const giveUp = next > event.createdAt.getTime() + GIVE_UP_MS;
    // Never the address or the content: the log is not the place for either.
    this.log.warn(
      `event ${event.id}, attempt ${event.attempts}: ${problem}${giveUp ? '; given up' : ''}`,
    );
    await this.repo.settle(
      event.id,
      giveUp ? { deadAt: new Date(now) } : { nextAttemptAt: new Date(next) },
    );
    return false;
  }

  /** Undefined when it arrived, else what went wrong. */
  private async send(event: OutgoingEvent): Promise<string | undefined> {
    try {
      const body = JSON.stringify({
        specversion: SPEC_VERSION,
        id: event.id,
        type: event.type,
        source: SOURCE,
        time: event.createdAt.toISOString(),
        data: event.data,
      });
      const timestamp = String(Math.floor(Date.now() / 1000));
      const secret = this.box!.open(event.linkId, event.secretEncrypted);
      const { status } = await this.peers.post(
        `${event.peerUrl}/integrations/events/${encodeURIComponent(event.linkId)}`,
        body,
        {
          'x-hh-timestamp': timestamp,
          'x-hh-signature': sign(secret, timestamp, body),
        },
      );
      return status >= 200 && status < 300 ? undefined : `answer ${status}`;
    } catch (e) {
      return (e as { code?: string }).code ?? 'no answer';
    }
  }
}
