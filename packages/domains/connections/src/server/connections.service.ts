import { AccountsService } from '@hl/accounts/server';
import { IdentityService, type AuthTenant } from '@hl/identity/server';
import { LedgerService } from '@hl/ledger/server';
import { MessagingService } from '@hl/messaging/server';
import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import {
  CODE_LENGTH,
  CONNECTIONS_CHANGED,
  envelope,
  formatCode,
  normalizeCode,
  pairRequest,
  pairResponse,
  PEER_SOURCE,
  SOURCE,
  SPEC_VERSION,
  TRIP_COMPLETED,
  tripCompleted,
} from '../shared/index.js';
import { ConnectionsRepository } from './connections.repository.js';
import { hashCode, isSigned, SecretBox } from './crypto.js';
import { PeerClient, peerUrl, type PeerAnswer } from './peer-client.js';

export const CODE_TTL_MS = 10 * 60_000;

const fail = (code: string) => new GraphQLError(code, { extensions: { code } });

export interface ConnectionsOptions {
  databaseUrl: string;
  /** 32 bytes in base64. Without it (or without `publicUrl`) the feature is off. */
  key?: string | undefined;
  /** Where other apps reach this API, over HTTPS. */
  publicUrl?: string | undefined;
}
export const CONNECTIONS_OPTIONS = Symbol('CONNECTIONS_OPTIONS');

export interface ConnectionView {
  id: string;
  host: string;
  draftAccountId: string | null;
  createdAt: Date;
  failing: boolean;
}

/** Pairing with another household app, and what comes in from it. Sending is `DeliveryService`. */
@Injectable()
export class ConnectionsService {
  private readonly log = new Logger(ConnectionsService.name);
  private readonly box: SecretBox | undefined;
  private readonly publicUrl: string | undefined;
  /** Checked against when a link does not exist, so that this takes the same time. */
  private readonly nobody = randomBytes(32).toString('base64url');

  constructor(
    @Inject(ConnectionsRepository) private readonly repo: ConnectionsRepository,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(MessagingService) private readonly messaging: MessagingService,
    @Inject(PeerClient) private readonly peers: PeerClient,
    @Inject(CONNECTIONS_OPTIONS) opts: ConnectionsOptions,
  ) {
    this.box = opts.key ? new SecretBox(opts.key) : undefined;
    this.publicUrl = opts.publicUrl?.replace(/\/+$/, '');
  }

  private on(): { box: SecretBox; publicUrl: string } {
    if (!this.box || !this.publicUrl) throw fail('CONNECTIONS_OFF');
    return { box: this.box, publicUrl: this.publicUrl };
  }

  // ---- for people ----

  async connections(tenant: TenantContext) {
    const enabled = Boolean(this.box && this.publicUrl);
    const links = enabled ? await this.repo.links(tenant.householdId) : [];
    return {
      enabled,
      baseUrl: (enabled && this.publicUrl) || null,
      links: links.map(({ peerUrl: url, ...l }): ConnectionView => ({
        id: l.id,
        host: new URL(url).host,
        draftAccountId: l.draftAccountId,
        createdAt: l.createdAt,
        failing: l.failing,
      })),
    };
  }

  private async view(tenant: TenantContext, id: string) {
    const { links } = await this.connections(tenant);
    const found = links.find((l) => l.id === id);
    if (!found) throw fail('CONNECTION_NOT_FOUND');
    return found;
  }

  /** For an owner, who types it into the other app. It shows once and works once. */
  async createPairingCode(tenant: AuthTenant, draftAccountId: string) {
    this.on();
    await this.identity.requireOwner(tenant);
    await this.accounts.assertOwned(tenant, [draftAccountId]);
    const code = formatCode(
      Array.from({ length: CODE_LENGTH }, () => randomInt(2 ** 32)),
    );
    const expiresAt = new Date(Date.now() + CODE_TTL_MS);
    await this.repo.saveCode(tenant.householdId, {
      codeHash: hashCode(normalizeCode(code)),
      draftAccountId,
      expiresAt,
    });
    return { code, expiresAt };
  }

  /** The other way round: an owner has the address of the other app and a code from it. */
  async connect(
    tenant: AuthTenant,
    input: { url: string; code: string; draftAccountId: string },
  ): Promise<ConnectionView> {
    const { box, publicUrl } = this.on();
    await this.identity.requireOwner(tenant);
    await this.accounts.assertOwned(tenant, [input.draftAccountId]);
    const url = await this.publicPeer(input.url);
    let answer: PeerAnswer;
    try {
      answer = await this.peers.post(
        `${url}/integrations/pair`,
        JSON.stringify({
          code: input.code.trim(),
          callbackUrl: publicUrl,
          source: SOURCE,
        }),
      );
    } catch {
      throw fail('PEER_UNREACHABLE');
    }
    const agreed = pairResponse.safeParse(parseJson(answer.body));
    if (answer.status !== 200 || !agreed.success) throw fail('PAIRING_REFUSED');
    const { linkId, secret } = agreed.data;
    const created = await this.repo.createLink(tenant.householdId, {
      id: linkId,
      peerUrl: url,
      secretEncrypted: box.seal(linkId, secret),
      draftAccountId: input.draftAccountId,
    });
    if (!created) throw fail('PAIRING_REFUSED');
    await this.changed(tenant.householdId);
    return this.view(tenant, linkId);
  }

  async setDraftAccount(
    tenant: AuthTenant,
    id: string,
    accountId: string,
  ): Promise<ConnectionView> {
    this.on();
    await this.identity.requireOwner(tenant);
    await this.accounts.assertOwned(tenant, [accountId]);
    if (!(await this.repo.setDraftAccount(tenant.householdId, id, accountId)))
      throw fail('CONNECTION_NOT_FOUND');
    return this.view(tenant, id);
  }

  /** At once, in both directions. What was received stays. */
  async disconnect(tenant: AuthTenant, id: string): Promise<boolean> {
    await this.identity.requireOwner(tenant);
    if (!(await this.repo.disconnect(tenant.householdId, id)))
      throw fail('CONNECTION_NOT_FOUND');
    return true;
  }

  private async publicPeer(raw: string): Promise<string> {
    try {
      const url = peerUrl(raw);
      await this.peers.assertPublic(url);
      return url;
    } catch {
      throw fail('INVALID_PEER_URL');
    }
  }

  /** So that the worker tells the new app about the bills. It would find out by itself, but later. */
  private async changed(householdId: string) {
    try {
      await this.messaging.publish(CONNECTIONS_CHANGED, { householdId });
    } catch (e) {
      this.log.warn(`could not publish ${CONNECTIONS_CHANGED}: ${String(e)}`);
    }
  }

  // ---- for the other app ----

  /** It sends the code an owner typed in. A code is used up by the first try, right or wrong. */
  async pair(body: unknown): Promise<{ linkId: string; secret: string }> {
    const { box } = this.on();
    const asked = pairRequest.safeParse(body);
    if (!asked.success) throw fail('PAIRING_REFUSED');
    const code = await this.repo.claimCode(
      hashCode(normalizeCode(asked.data.code)),
      new Date(),
    );
    if (!code) throw fail('PAIRING_REFUSED');
    const url = await this.publicPeer(asked.data.callbackUrl);
    const linkId = randomUUID();
    const secret = randomBytes(32).toString('base64url');
    await this.repo.createLink(code.householdId, {
      id: linkId,
      peerUrl: url,
      secretEncrypted: box.seal(linkId, secret),
      draftAccountId: code.draftAccountId,
    });
    await this.changed(code.householdId);
    return { linkId, secret };
  }

  /**
   * An event, delivered at least once and in any order. Whatever cannot be proven to come from the
   * other app gets one and the same refusal; what we have no use for is accepted and ignored.
   */
  async receive(
    linkId: string,
    signed: { timestamp?: string | undefined; signature?: string | undefined },
    body: Buffer,
    now = Date.now(),
  ): Promise<void> {
    const { box } = this.on();
    const link = await this.repo.findLink(linkId);
    const secret = link ? box.open(link.id, link.secretEncrypted) : this.nobody;
    const { timestamp, signature } = signed;
    if (!isSigned(secret, timestamp, signature, body, now) || !link)
      throw fail('INVALID_SIGNATURE');

    const event = envelope.safeParse(parseJson(body.toString('utf8')));
    if (!event.success) throw fail('INVALID_EVENT');
    const { id, type, source, specversion, data } = event.data;
    if (
      specversion !== SPEC_VERSION ||
      type !== TRIP_COMPLETED ||
      source !== PEER_SOURCE
    )
      return;
    const trip = tripCompleted.safeParse(data);
    if (!trip.success) throw fail('INVALID_EVENT');
    const { tripRef, date, store, total } = trip.data;
    const tenant = { householdId: link.householdId };
    await this.repo.transaction(async () => {
      if (!(await this.repo.receive(link.householdId, link.id, id))) return;
      // In the household's only currency, and into an account it still has.
      const accounts = await this.accounts.list(tenant);
      const account =
        accounts.find((a) => a.id === link.draftAccountId) ?? accounts[0];
      const amount = Number(total.amount);
      if (!account || account.currency !== total.currency || amount === 0) {
        this.log.warn(`event ${id} does not fit the household; ignored`);
        return;
      }
      await this.ledger.createDraft(tenant, {
        accountId: account.id,
        date,
        amount: -amount,
        currency: total.currency,
        description: store ?? '',
        key: `draft:${link.id}:${tripRef}`,
      });
    });
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}
