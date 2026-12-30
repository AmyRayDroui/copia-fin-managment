import {
  BalancesService,
  isDay,
  LedgerService,
  MAX_AMOUNT,
} from '@hl/ledger/server';
import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import {
  holdingKinds,
  MAX_HOLDING_NAME,
  MAX_MONTHS,
  monthEnd,
  monthsBetween,
  netWorthHistory,
  valueOn,
  type HoldingKind,
  type NetWorthPoint,
} from '../shared/index.js';
import {
  NetWorthRepository,
  type HoldingData,
  type HoldingView,
  type ValuationView,
} from './networth.repository.js';

const fail = (code: string) => new GraphQLError(code, { extensions: { code } });
const isMonth = (s: string) => /^\d{4}-\d{2}$/.test(s) && isDay(`${s}-01`);

export interface HoldingInput {
  kind: string;
  name: string;
}

@Injectable()
export class NetWorthService {
  constructor(
    @Inject(NetWorthRepository) private readonly repo: NetWorthRepository,
    @Inject(BalancesService) private readonly balances: BalancesService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
  ) {}

  holdings(tenant: TenantContext): Promise<HoldingView[]> {
    return this.repo.list(tenant.householdId);
  }

  /** One point per month, at its last day. */
  async history(
    tenant: TenantContext,
    fromMonth: string,
    toMonth: string,
  ): Promise<NetWorthPoint[]> {
    if (!isMonth(fromMonth) || !isMonth(toMonth) || fromMonth > toMonth)
      throw fail('INVALID_FILTER');
    const months = monthsBetween(fromMonth, toMonth);
    if (months.length > MAX_MONTHS) throw fail('INVALID_FILTER');
    const [holdings, balances] = await Promise.all([
      this.holdings(tenant),
      this.balances.on(tenant, months.map(monthEnd)),
    ]);
    return netWorthHistory(
      months,
      (day) => balances.filter((b) => b.day === day).map((b) => b.balance),
      holdings,
    );
  }

  /** For goals: what each account and open holding is worth at the end of `day`, by id. */
  async values(
    tenant: TenantContext,
    day: string,
  ): Promise<Map<string, number>> {
    const [holdings, balances] = await Promise.all([
      this.holdings(tenant),
      this.balances.on(tenant, [day]),
    ]);
    const out = new Map(balances.map((b) => [b.accountId, b.balance]));
    for (const h of holdings) {
      const value = valueOn(h, day);
      if (value !== undefined) out.set(h.id, value);
    }
    return out;
  }

  /** For goals: throws ACCOUNT_NOT_FOUND unless it is this household's. */
  async assertAccount(tenant: TenantContext, id: string): Promise<void> {
    if (!(await this.ledger.accountIds(tenant)).includes(id))
      throw fail('ACCOUNT_NOT_FOUND');
  }

  private data(input: HoldingInput): HoldingData {
    const name = input.name.trim();
    if (
      name === '' ||
      name.length > MAX_HOLDING_NAME ||
      !(holdingKinds as readonly string[]).includes(input.kind)
    )
      throw fail('INVALID_HOLDING');
    return { name, kind: input.kind as HoldingKind };
  }

  private assertValuation({ date, value }: ValuationView) {
    if (!isDay(date) || !(value >= 0 && value <= MAX_AMOUNT))
      throw fail('INVALID_HOLDING');
  }

  private async require(tenant: TenantContext, id: string) {
    const found = (await this.holdings(tenant)).find((h) => h.id === id);
    if (!found) throw fail('HOLDING_NOT_FOUND');
    return found;
  }

  async create(
    tenant: TenantContext,
    input: HoldingInput,
    first: ValuationView,
  ): Promise<HoldingView> {
    const data = this.data(input);
    this.assertValuation(first);
    const id = await this.repo.create(tenant.householdId, data, first);
    return this.require(tenant, id);
  }

  private async patch(
    tenant: TenantContext,
    id: string,
    patch: Parameters<NetWorthRepository['update']>[2],
  ) {
    if (!(await this.repo.update(tenant.householdId, id, patch)))
      throw fail('HOLDING_NOT_FOUND');
    return this.require(tenant, id);
  }

  update(tenant: TenantContext, id: string, input: HoldingInput) {
    return this.patch(tenant, id, this.data(input));
  }

  /** Null opens it again. */
  close(tenant: TenantContext, id: string, closedOn: string | null) {
    if (closedOn !== null && !isDay(closedOn)) throw fail('INVALID_HOLDING');
    return this.patch(tenant, id, { closedOn });
  }

  async delete(tenant: TenantContext, id: string): Promise<boolean> {
    if (!(await this.repo.delete(tenant.householdId, id)))
      throw fail('HOLDING_NOT_FOUND');
    return true;
  }

  async recordValuation(
    tenant: TenantContext,
    id: string,
    valuation: ValuationView,
  ): Promise<HoldingView> {
    this.assertValuation(valuation);
    await this.require(tenant, id);
    await this.repo.saveValuation(tenant.householdId, id, valuation);
    return this.require(tenant, id);
  }

  async deleteValuation(
    tenant: TenantContext,
    id: string,
    date: string,
  ): Promise<HoldingView> {
    if (
      !isDay(date) ||
      !(await this.repo.deleteValuation(tenant.householdId, id, date))
    )
      throw fail('HOLDING_NOT_FOUND');
    return this.require(tenant, id);
  }
}
