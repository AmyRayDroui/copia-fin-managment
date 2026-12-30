import { sum } from '@hl/money';
import { isDebt, monthEnd } from '@hl/networth';
import { NetWorthService } from '@hl/networth/server';
import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import { MAX_GOAL_NAME, neededPerMonth } from '../shared/index.js';
import {
  GoalsRepository,
  type GoalData,
  type GoalView,
} from './goals.repository.js';

const fail = (code: string) => new GraphQLError(code, { extensions: { code } });
const MAX_AMOUNT = 999_999_999_999.99; // fits NUMERIC(14,2)
const isDay = (s: string) => {
  const d = new Date(s);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    !Number.isNaN(d.getTime()) &&
    d.toISOString().slice(0, 10) === s
  );
};
const today = () => new Date().toISOString().slice(0, 10);

export interface GoalInput {
  name: string;
  target: number;
  targetDate?: string | null;
  linkedAccountId?: string | null;
  linkedHoldingId?: string | null;
}
export interface Goal extends GoalView {
  /** Null while the linked account has no opening balance, or the holding is closed. */
  saved: number | null;
  neededPerMonth: number | null;
}

@Injectable()
export class GoalsService {
  constructor(
    @Inject(GoalsRepository) private readonly repo: GoalsRepository,
    @Inject(NetWorthService) private readonly netWorth: NetWorthService,
  ) {}

  async list(tenant: TenantContext): Promise<Goal[]> {
    const goals = await this.repo.list(tenant.householdId);
    const now = today();
    const linked = (g: GoalData) => g.linkedAccountId ?? g.linkedHoldingId;
    const values = goals.some(linked)
      ? await this.netWorth.values(tenant, monthEnd(now))
      : new Map<string, number>();
    return goals.map((g) => {
      const link = linked(g);
      const saved = link
        ? (values.get(link) ?? null)
        : sum(g.contributions.map((c) => c.amount));
      return {
        ...g,
        saved,
        neededPerMonth:
          saved === null
            ? null
            : neededPerMonth(g.target, saved, g.targetDate, now),
      };
    });
  }

  private async require(tenant: TenantContext, id: string): Promise<Goal> {
    const found = (await this.list(tenant)).find((g) => g.id === id);
    if (!found) throw fail('GOAL_NOT_FOUND');
    return found;
  }

  private async data(
    tenant: TenantContext,
    input: GoalInput,
  ): Promise<GoalData> {
    const name = input.name.trim();
    const targetDate = input.targetDate ?? null;
    const linkedAccountId = input.linkedAccountId ?? null;
    const linkedHoldingId = input.linkedHoldingId ?? null;
    if (
      name === '' ||
      name.length > MAX_GOAL_NAME ||
      !(input.target > 0 && input.target <= MAX_AMOUNT) ||
      (targetDate !== null && !isDay(targetDate)) ||
      (linkedAccountId && linkedHoldingId)
    )
      throw fail('INVALID_GOAL');
    if (linkedAccountId)
      await this.netWorth.assertAccount(tenant, linkedAccountId);
    if (linkedHoldingId) {
      const holding = (await this.netWorth.holdings(tenant)).find(
        (h) => h.id === linkedHoldingId,
      );
      if (!holding) throw fail('HOLDING_NOT_FOUND');
      if (isDebt(holding.kind)) throw fail('INVALID_GOAL'); // a debt is not savings
    }
    return {
      name,
      target: input.target,
      targetDate,
      linkedAccountId,
      linkedHoldingId,
    };
  }

  async create(tenant: TenantContext, input: GoalInput): Promise<Goal> {
    const data = await this.data(tenant, input);
    return this.require(
      tenant,
      await this.repo.create(tenant.householdId, data),
    );
  }

  /** Contributions stay when it starts to follow something; they count again if that ends. */
  async update(
    tenant: TenantContext,
    id: string,
    input: GoalInput,
  ): Promise<Goal> {
    const data = await this.data(tenant, input);
    if (!(await this.repo.update(tenant.householdId, id, data)))
      throw fail('GOAL_NOT_FOUND');
    return this.require(tenant, id);
  }

  async delete(tenant: TenantContext, id: string): Promise<boolean> {
    if (!(await this.repo.delete(tenant.householdId, id)))
      throw fail('GOAL_NOT_FOUND');
    return true;
  }

  async addContribution(
    tenant: TenantContext,
    goalId: string,
    date: string,
    amount: number,
  ): Promise<Goal> {
    const goal = await this.require(tenant, goalId);
    if (goal.linkedAccountId || goal.linkedHoldingId) throw fail('GOAL_LINKED');
    if (!isDay(date) || amount === 0 || !(Math.abs(amount) <= MAX_AMOUNT))
      throw fail('INVALID_GOAL');
    await this.repo.addContribution(tenant.householdId, goalId, {
      date,
      amount,
    });
    return this.require(tenant, goalId);
  }

  async deleteContribution(tenant: TenantContext, id: string): Promise<Goal> {
    const goalId = await this.repo.deleteContribution(tenant.householdId, id);
    if (!goalId) throw fail('GOAL_NOT_FOUND');
    return this.require(tenant, goalId);
  }
}
