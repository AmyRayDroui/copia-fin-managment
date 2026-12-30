import {
  LedgerService,
  MAX_AMOUNT,
  type TransactionFilter,
  type TransactionView,
} from '@hl/ledger/server';
import { MessagingService } from '@hl/messaging/server';
import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import { createHash } from 'node:crypto';
import {
  BILLS_CHANGED,
  canMatchItself,
  coversCharges,
  dayInMonth,
  daysBetween,
  billsRange,
  dueDates,
  findRecurring,
  isDay,
  LOOK_BACK_MONTHS,
  MATCH_DAYS,
  matchPayments,
  MAX_BILL_NAME,
  MAX_BILL_PATTERN,
  MAX_EVERY_MONTHS,
  shiftDays,
  type RecurringBill,
} from '../shared/index.js';
import {
  BillsRepository,
  type BillData,
  type BillView,
  type OccurrenceView,
} from './bills.repository.js';

const fail = (code: string) => new GraphQLError(code, { extensions: { code } });
const today = () => new Date().toISOString().slice(0, 10);

/** A statement may be imported months late; older bills are matched by hand. */
export const MATCH_BACK_DAYS = 180;
/** How far from the due date someone may look for the payment by hand. */
export const CANDIDATE_DAYS = 31;
export const MAX_CANDIDATES = 10;
export const MAX_RANGE_DAYS = 400;
const PAGE = 200;

export interface BillInput {
  name: string;
  accountId?: string | null;
  categoryId?: string | null;
  expectedAmount: number;
  isEstimate?: boolean | null;
  everyMonths?: number | null;
  /** The first due date. */
  startsOn: string;
  /** Only needed when `startsOn` falls on a shorter month's last day; else its own day. */
  dayOfMonth?: number | null;
  endsOn?: string | null;
  matchPattern?: string | null;
}
export type BillSuggestion = Omit<RecurringBill, 'key'> & {
  id: string;
};

@Injectable()
export class BillsService {
  private readonly log = new Logger(BillsService.name);

  constructor(
    @Inject(BillsRepository) private readonly repo: BillsRepository,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(MessagingService) private readonly messaging: MessagingService,
  ) {}

  /** A failed publish must not fail a write that already committed. */
  private async changed({ householdId }: TenantContext) {
    try {
      await this.messaging.publish(BILLS_CHANGED, { householdId });
    } catch (e) {
      this.log.warn(`could not publish ${BILLS_CHANGED}: ${String(e)}`);
    }
  }

  // ---- bills ----

  list(tenant: TenantContext): Promise<BillView[]> {
    return this.repo.list(tenant.householdId);
  }

  private async validate(
    tenant: TenantContext,
    input: BillInput,
  ): Promise<BillData> {
    const name = input.name.trim();
    const matchPattern = input.matchPattern?.trim() || null;
    const everyMonths = input.everyMonths ?? 1;
    const endsOn = input.endsOn ?? null;
    if (
      name === '' ||
      name.length > MAX_BILL_NAME ||
      (matchPattern?.length ?? 0) > MAX_BILL_PATTERN ||
      !(input.expectedAmount > 0 && input.expectedAmount <= MAX_AMOUNT) ||
      !Number.isInteger(everyMonths) ||
      everyMonths < 1 ||
      everyMonths > MAX_EVERY_MONTHS ||
      !isDay(input.startsOn) ||
      (endsOn !== null && (!isDay(endsOn) || endsOn < input.startsOn))
    )
      throw fail('INVALID_BILL');
    const dayOfMonth = input.dayOfMonth ?? Number(input.startsOn.slice(8));
    if (
      !Number.isInteger(dayOfMonth) ||
      dayOfMonth < 1 ||
      dayOfMonth > 31 ||
      dayInMonth(input.startsOn, 0, dayOfMonth) !== input.startsOn
    )
      throw fail('INVALID_BILL');
    const accountId = input.accountId ?? null;
    if (
      accountId &&
      !(await this.ledger.accountIds(tenant)).includes(accountId)
    )
      throw fail('ACCOUNT_NOT_FOUND');
    const categoryId = input.categoryId ?? null;
    if (
      categoryId &&
      !(await this.ledger.categories(tenant)).some((c) => c.id === categoryId)
    )
      throw fail('CATEGORY_NOT_FOUND');
    return {
      name,
      accountId,
      categoryId,
      expectedAmount: input.expectedAmount,
      isEstimate: input.isEstimate ?? false,
      everyMonths,
      dayOfMonth,
      startsOn: input.startsOn,
      endsOn,
      matchPattern,
    };
  }

  async create(tenant: TenantContext, input: BillInput): Promise<BillView> {
    const data = await this.validate(tenant, input);
    const bill = await this.repo.transaction(async () => {
      const created = await this.repo.create(tenant.householdId, data);
      await this.extend(tenant, created);
      return created;
    });
    await this.matchDue(tenant);
    await this.changed(tenant);
    return bill;
  }

  /** What was paid or skipped stays; a new schedule replaces only what is still due. */
  async update(
    tenant: TenantContext,
    id: string,
    input: BillInput,
  ): Promise<BillView> {
    const data = await this.validate(tenant, input);
    const bill = await this.repo.transaction(async () => {
      const before = await this.repo.lock(tenant.householdId, id);
      if (!before) throw fail('BILL_NOT_FOUND');
      const updated = await this.repo.update(tenant.householdId, id, data);
      const schedule = (b: BillData) =>
        [b.startsOn, b.dayOfMonth, b.everyMonths, b.endsOn].join();
      if (schedule(before) !== schedule(data)) {
        await this.repo.deleteDue(tenant.householdId, id);
        await this.extend(tenant, updated);
      }
      return updated;
    });
    await this.matchDue(tenant);
    await this.changed(tenant);
    return bill;
  }

  async delete(tenant: TenantContext, id: string): Promise<boolean> {
    if (!(await this.repo.delete(tenant.householdId, id)))
      throw fail('BILL_NOT_FOUND');
    await this.changed(tenant);
    return true;
  }

  /**
   * Adds the occurrences missing around today; running it again adds nothing. A bill is due once a
   * month at most, so a month that has one (paid before the schedule changed, say) gets no second.
   * Call it with the bill locked, or just created.
   */
  private async extend(tenant: TenantContext, bill: BillView): Promise<number> {
    const now = today();
    const month = (d: string) => d.slice(0, 7);
    const has = new Set(
      (await this.repo.dueDatesOf(tenant.householdId, bill.id)).map(month),
    );
    const { from, to } = billsRange(now);
    const missing = dueDates(bill, from, to).filter((d) => !has.has(month(d)));
    if (missing.length === 0) return 0;
    return this.repo.addOccurrences(tenant.householdId, bill.id, missing);
  }

  /** For the worker's timer: keeps every household's bills 60 days ahead. Returns how many it added. */
  async extendAll(): Promise<number> {
    let total = 0;
    const households = new Set<string>();
    let after: string | null = null;
    for (;;) {
      const page = await this.repo.page(after, PAGE);
      for (const { id, householdId } of page) {
        const added = await this.repo.transaction(async () => {
          const bill = await this.repo.lock(householdId, id);
          return bill ? this.extend({ householdId }, bill) : 0;
        });
        if (added > 0) households.add(householdId);
        total += added;
      }
      if (page.length < PAGE) break;
      after = page.at(-1)!.id;
    }
    for (const householdId of households) {
      await this.matchDue({ householdId });
      await this.changed({ householdId });
    }
    return total;
  }

  // ---- occurrences ----

  occurrences(
    tenant: TenantContext,
    from: string,
    to: string,
  ): Promise<OccurrenceView[]> {
    if (
      !isDay(from) ||
      !isDay(to) ||
      from > to ||
      daysBetween(from, to) > MAX_RANGE_DAYS
    )
      return Promise.reject(fail('INVALID_FILTER'));
    return this.repo.occurrences(tenant.householdId, { from, to });
  }

  private async require(tenant: TenantContext, id: string) {
    const found = await this.repo.findOccurrence(tenant.householdId, id);
    if (!found) throw fail('BILL_NOT_FOUND');
    return found;
  }

  /** A person says which transaction paid it; null = it was paid some other way. */
  async match(
    tenant: TenantContext,
    id: string,
    transactionId: string | null,
  ): Promise<OccurrenceView> {
    const { bill } = await this.require(tenant, id);
    if (transactionId) {
      const payment = await this.ledger.transaction(tenant, transactionId);
      if (payment.amount >= 0 || payment.origin === 'draft')
        throw fail('INVALID_MATCH');
      const result = await this.repo.match(
        tenant.householdId,
        id,
        transactionId,
      );
      if (result === 'taken') throw fail('TRANSACTION_ALREADY_MATCHED');
      if (result === 'gone') throw fail('BILL_NOT_FOUND');
      await this.categorize(tenant, bill, payment);
    } else await this.repo.close(tenant.householdId, id, 'paid');
    await this.changed(tenant);
    return this.require(tenant, id);
  }

  async skip(tenant: TenantContext, id: string): Promise<OccurrenceView> {
    await this.require(tenant, id);
    await this.repo.close(tenant.householdId, id, 'skipped');
    await this.changed(tenant);
    return this.require(tenant, id);
  }

  /** Undoes a match, "paid" or "skipped". The transaction is never matched to it again by itself. */
  async reopen(tenant: TenantContext, id: string): Promise<OccurrenceView> {
    const { transactionId } = await this.require(tenant, id);
    await this.repo.reopen(tenant.householdId, id, transactionId);
    await this.changed(tenant);
    return this.require(tenant, id);
  }

  /** The bill's category, unless someone chose one. */
  private async categorize(
    tenant: TenantContext,
    bill: BillView,
    payment: Pick<TransactionView, 'id' | 'kind' | 'categoryId'>,
  ) {
    if (bill.categoryId && payment.kind === 'regular' && !payment.categoryId)
      await this.ledger.bulkCategorize(tenant, [payment.id], bill.categoryId, {
        onlyUncategorized: true,
      });
  }

  private async rows(
    tenant: TenantContext,
    filter: TransactionFilter,
  ): Promise<TransactionView[]> {
    const out: TransactionView[] = [];
    let after: string | null = null;
    do {
      const page = await this.ledger.transactions(tenant, filter, after, PAGE);
      out.push(...page.edges.map((e) => e.node));
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (after);
    return out;
  }

  private async unmatched<T extends { id: string }>(
    tenant: TenantContext,
    rows: T[],
  ): Promise<T[]> {
    const taken = new Set(
      await this.repo.matchedAmong(
        tenant.householdId,
        rows.map((r) => r.id),
      ),
    );
    return rows.filter((r) => !taken.has(r.id));
  }

  /** Rows that could be the payment, closest amount first. */
  async candidates(
    tenant: TenantContext,
    id: string,
  ): Promise<TransactionView[]> {
    const { bill, dueDate } = await this.require(tenant, id);
    const rows = await this.rows(tenant, {
      from: shiftDays(dueDate, -CANDIDATE_DAYS),
      to: shiftDays(dueDate, CANDIDATE_DAYS),
    });
    const off = (r: TransactionView) =>
      Math.abs(-r.amount - bill.expectedAmount);
    return (
      await this.unmatched(
        tenant,
        rows.filter((r) => r.amount < 0),
      )
    )
      .sort((a, b) => off(a) - off(b) || b.date.localeCompare(a.date))
      .slice(0, MAX_CANDIDATES);
  }

  /** Finds the payments of due bills. Returns how many it found. */
  async matchDue(tenant: TenantContext): Promise<number> {
    const now = today();
    const due = (
      await this.repo.occurrences(tenant.householdId, {
        from: shiftDays(now, -MATCH_BACK_DAYS),
        to: shiftDays(now, MATCH_DAYS),
        onlyDue: true,
      })
    ).filter((o) => canMatchItself(o.bill));
    if (due.length === 0) return 0;
    const rows = await this.unmatched(
      tenant,
      await this.rows(tenant, {
        from: shiftDays(due[0]!.dueDate, -MATCH_DAYS),
        to: shiftDays(due.at(-1)!.dueDate, MATCH_DAYS),
      }),
    );
    let n = 0;
    for (const { occurrenceId, transactionId } of matchPayments(due, rows)) {
      const result = await this.repo.match(
        tenant.householdId,
        occurrenceId,
        transactionId,
        { onlyDue: true },
      );
      if (result !== 'matched') continue; // settled a moment ago
      n++;
      await this.categorize(
        tenant,
        due.find((o) => o.id === occurrenceId)!.bill,
        rows.find((r) => r.id === transactionId)!,
      );
    }
    return n;
  }

  /** For the worker: the ledger changed. */
  async onLedgerChanged(tenant: TenantContext): Promise<void> {
    await this.matchDue(tenant);
    // Even without a match: a payment may have been deleted, which made its bill due again.
    await this.changed(tenant);
  }

  // ---- suggestions ----

  /** Charges that look like bills nobody added yet, soonest first. */
  async suggestions(tenant: TenantContext): Promise<BillSuggestion[]> {
    const now = today();
    const [bills, dismissed, rows] = await Promise.all([
      this.list(tenant),
      this.repo.dismissed(tenant.householdId),
      this.rows(tenant, {
        kind: 'regular',
        from: dayInMonth(now, -LOOK_BACK_MONTHS, 1),
        to: now,
      }),
    ]);
    const found = findRecurring(
      rows.filter((r) => r.amount < 0),
      now,
    );
    const paid = new Set(
      await this.repo.matchedAmong(
        tenant.householdId,
        found.flatMap((s) => s.chargeIds),
      ),
    );
    const known = (s: RecurringBill) =>
      s.chargeIds.some((id) => paid.has(id)) ||
      bills.some((b) => coversCharges(b, s));
    return found
      .filter((s) => !known(s))
      .map(({ key, ...s }) => ({
        ...s,
        // Hashed: the key contains a description, which has no business in another table.
        id: createHash('sha256').update(key).digest('hex'),
      }))
      .filter((s) => !dismissed.includes(s.id))
      .sort(
        (a, b) =>
          a.startsOn.localeCompare(b.startsOn) || a.id.localeCompare(b.id),
      );
  }

  /** It never comes back. */
  async dismissSuggestion(tenant: TenantContext, id: string): Promise<boolean> {
    if (!/^[0-9a-f]{64}$/.test(id)) throw fail('BILL_SUGGESTION_NOT_FOUND');
    await this.repo.dismiss(tenant.householdId, id);
    return true;
  }
}
