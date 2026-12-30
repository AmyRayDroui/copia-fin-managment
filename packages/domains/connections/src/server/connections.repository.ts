import type { BillDue } from '../shared/index.js';

export interface LinkView {
  id: string;
  householdId: string;
  peerUrl: string;
  draftAccountId: string | null;
  createdAt: Date;
}
export interface SealedLink extends LinkView {
  secretEncrypted: Uint8Array;
}
export interface NewLink {
  id: string;
  peerUrl: string;
  secretEncrypted: Uint8Array;
  draftAccountId: string | null;
}
export interface OutgoingEvent {
  id: string;
  linkId: string;
  peerUrl: string;
  secretEncrypted: Uint8Array;
  type: string;
  data: unknown;
  /** Including the one about to be made. */
  attempts: number;
  createdAt: Date;
}

/** Persistence boundary of connections. `householdId` comes first where one household is meant. */
export abstract class ConnectionsRepository {
  /** All or nothing; other domains' repositories join it. */
  abstract transaction<T>(fn: () => Promise<T>): Promise<T>;

  /** Connected ones only, with whether deliveries have been failing lately. */
  abstract links(
    householdId: string,
  ): Promise<(LinkView & { failing: boolean })[]>;
  /** For an incoming event, which names only the link. */
  abstract findLink(id: string): Promise<SealedLink | null>;
  /** Null once it is disconnected. Holds until the transaction ends. */
  abstract lockLink(householdId: string, id: string): Promise<LinkView | null>;
  /** False when the id is taken. An earlier link to the same address is disconnected. */
  abstract createLink(householdId: string, link: NewLink): Promise<boolean>;
  abstract setDraftAccount(
    householdId: string,
    id: string,
    draftAccountId: string,
  ): Promise<boolean>;
  /** Forgets the secret and what was still to be sent; what was received stays. */
  abstract disconnect(householdId: string, id: string): Promise<boolean>;

  /** Replaces the household's earlier code. */
  abstract saveCode(
    householdId: string,
    code: { codeHash: string; draftAccountId: string; expiresAt: Date },
  ): Promise<void>;
  /** Uses the code up: it works once, even for two at the same moment. */
  abstract claimCode(
    codeHash: string,
    now: Date,
  ): Promise<{ householdId: string; draftAccountId: string | null } | null>;

  /** False when this event was received before. */
  abstract receive(
    householdId: string,
    linkId: string,
    eventId: string,
  ): Promise<boolean>;

  /** Every household with a connected app. */
  abstract connectedHouseholds(): Promise<string[]>;
  /** The last thing the other app was told about each due date. */
  abstract told(householdId: string, linkId: string): Promise<BillDue[]>;
  /** Replaces what was not sent yet about the same due dates. */
  abstract enqueue(
    householdId: string,
    linkId: string,
    type: string,
    events: BillDue[],
  ): Promise<void>;
  /** Events of every household that are due, reserved for the caller until `leaseUntil`. */
  abstract claimDue(
    now: Date,
    leaseUntil: Date,
    take: number,
  ): Promise<OutgoingEvent[]>;
  abstract settle(
    eventId: string,
    result: { deliveredAt: Date } | { nextAttemptAt: Date } | { deadAt: Date },
  ): Promise<void>;
  /** Forgets events that can no longer matter. */
  abstract prune(sentBefore: Date, receivedBefore: Date): Promise<void>;
}
