import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import type { TransactionView } from './ledger.repository.js';
import { LedgerService } from './ledger.service.js';
import { SuggestionsRepository } from './suggestions.repository.js';
import { findSettlements, oneToOne } from './suggestions.js';

export const MAX_SUGGESTIONS = 50;

export interface Suggestion {
  /** Made of the rows it is about, so the same suggestion always has the same id. */
  id: string;
  kind: 'transfer_pair' | 'card_settlement';
  /** The money going out first; for a pair, then its other side. */
  transactions: TransactionView[];
  counterpartAccountId: string;
  /** Card settlement: the purchases it pays for. */
  chargeCount: number | null;
  chargesFrom: string | null;
  chargesTo: string | null;
}

/** Transfers the household has probably not marked yet. A person confirms every one of them. */
@Injectable()
export class SuggestionsService {
  constructor(
    @Inject(SuggestionsRepository) private readonly repo: SuggestionsRepository,
    @Inject(LedgerService) private readonly ledger: LedgerService,
  ) {}

  /** Newest first. */
  async list(tenant: TenantContext): Promise<Suggestion[]> {
    const hh = tenant.householdId;
    const [pairs, debits, files, days, dismissed] = await Promise.all([
      this.repo.pairs(hh),
      this.repo.debits(hh),
      this.repo.cardFiles(hh),
      this.repo.cardDays(hh),
      this.repo.dismissed(hh),
    ]);
    const no = new Set(dismissed);
    const open = <T extends { id: string }>(s: T) => !no.has(s.id);

    // Dismissed pairs go first: a "no" frees both rows for their next best match.
    const pairItems = oneToOne(
      pairs.map((p) => ({ ...p, id: `pair:${p.out}:${p.into}` })).filter(open),
    );
    const paired = new Set(pairItems.map((p) => p.out));
    const settlements = findSettlements(
      debits.filter((d) => !paired.has(d.id)),
      files,
      days,
    )
      .map((s) => ({ ...s, id: `card:${s.debit.id}:${s.accountId}` }))
      .filter(open);

    const rows = new Map(
      (
        await this.repo.transactions(hh, [
          ...pairItems.flatMap((p) => [p.out, p.into]),
          ...settlements.map((s) => s.debit.id),
        ])
      ).map((r) => [r.id, r]),
    );
    const none = { chargeCount: null, chargesFrom: null, chargesTo: null };
    const all: Suggestion[] = [
      ...pairItems.flatMap(({ id, out, into }) => {
        const [a, b] = [rows.get(out), rows.get(into)];
        if (!a || !b) return []; // deleted a moment ago
        const kind = 'transfer_pair' as const;
        const counterpartAccountId = b.accountId;
        return [
          { id, kind, transactions: [a, b], counterpartAccountId, ...none },
        ];
      }),
      ...settlements.flatMap((s) => {
        const debit = rows.get(s.debit.id);
        if (!debit) return [];
        return [
          {
            id: s.id,
            kind: 'card_settlement' as const,
            transactions: [debit],
            counterpartAccountId: s.accountId,
            chargeCount: s.count,
            chargesFrom: s.from,
            chargesTo: s.to,
          },
        ];
      }),
    ];
    return all
      .sort(
        (x, y) =>
          y.transactions[0]!.date.localeCompare(x.transactions[0]!.date) ||
          x.id.localeCompare(y.id),
      )
      .slice(0, MAX_SUGGESTIONS);
  }

  private async require(tenant: TenantContext, id: string) {
    const found = (await this.list(tenant)).find((s) => s.id === id);
    if (!found)
      throw new GraphQLError('SUGGESTION_NOT_FOUND', {
        extensions: { code: 'SUGGESTION_NOT_FOUND' },
      });
    return found;
  }

  async accept(tenant: TenantContext, id: string): Promise<boolean> {
    const s = await this.require(tenant, id);
    const [out, into] = s.transactions;
    await this.ledger.markTransfer(
      tenant,
      out!.id,
      into
        ? { pairWithId: into.id }
        : { counterpartAccountId: s.counterpartAccountId },
    );
    return true;
  }

  /** It never comes back, even after the rows change. Dismissing twice is fine. */
  async dismiss(tenant: TenantContext, id: string): Promise<boolean> {
    if (!(await this.repo.dismissed(tenant.householdId)).includes(id)) {
      await this.require(tenant, id);
      await this.repo.dismiss(tenant.householdId, id);
    }
    return true;
  }
}
