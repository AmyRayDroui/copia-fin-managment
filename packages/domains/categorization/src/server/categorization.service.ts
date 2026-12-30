import { LedgerService } from '@hl/ledger/server';
import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import {
  MAX_PATTERN_LENGTH,
  ruleMatches,
  type RuleLike,
  type RuleMatch,
} from '../shared/index.js';
import {
  CategorizationRepository,
  type RuleData,
  type RuleView,
} from './categorization.repository.js';
import { defaultRules } from './default-rules.js';
import { applyRule, compilePattern } from './rule-engine.js';

const fail = (code: string) => new GraphQLError(code, { extensions: { code } });

export interface RuleInput {
  match: string;
  pattern: string;
  /** Exactly one of the two: a category, or the other account of a transfer. */
  categoryId?: string | null;
  transferAccountId?: string | null;
  priority: number;
}

@Injectable()
export class CategorizationService implements OnModuleInit {
  constructor(
    @Inject(CategorizationRepository)
    private readonly repo: CategorizationRepository,
    @Inject(LedgerService) private readonly ledger: LedgerService,
  ) {}

  onModuleInit() {
    this.ledger.registerCleanup({
      categoryDeleted: (tenant, categoryId) =>
        this.repo.deleteByCategory(tenant.householdId, categoryId),
    });
  }

  list(tenant: TenantContext): Promise<RuleView[]> {
    return this.repo.list(tenant.householdId);
  }

  /**
   * For the import pipeline: the household's rules, minus those pointing at a category or account
   * that no longer exists (so one stale rule cannot fail a whole import), followed by the built-in
   * keyword rules for the system categories.
   */
  async activeRules(tenant: TenantContext): Promise<RuleLike[]> {
    const [rules, categories, accountIds] = await Promise.all([
      this.list(tenant),
      this.ledger.categories(tenant),
      this.ledger.accountIds(tenant),
    ]);
    const ids = new Set([...categories.map((c) => c.id), ...accountIds]);
    return [
      ...rules.filter((r) => ids.has(r.categoryId ?? r.transferAccountId!)),
      ...defaultRules(categories),
    ];
  }

  /**
   * Applies the rules to the household's uncategorized rows; returns how many changed. A row that
   * gets a category, or is marked as a transfer, while this runs keeps it.
   */
  async applyRules(tenant: TenantContext): Promise<number> {
    const rules = await this.activeRules(tenant);
    const byCategory = new Map<string, string[]>();
    const byAccount = new Map<string, string[]>();
    const add = (to: Map<string, string[]>, key: string, id: string) =>
      to.set(key, [...(to.get(key) ?? []), id]);
    let after: string | null = null;
    do {
      const page = await this.ledger.transactions(
        tenant,
        { uncategorized: true, kind: 'regular' },
        after,
        200,
      );
      for (const { node } of page.edges) {
        const r = applyRule(node, rules);
        if (r.categoryId) add(byCategory, r.categoryId, node.id);
        if (r.counterpartAccountId)
          add(byAccount, r.counterpartAccountId, node.id);
      }
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (after);
    let n = 0;
    for (const [categoryId, ids] of byCategory)
      for (let i = 0; i < ids.length; i += 1000)
        n += await this.ledger.bulkCategorize(
          tenant,
          ids.slice(i, i + 1000),
          categoryId,
          { onlyUncategorized: true },
        );
    for (const [accountId, ids] of byAccount)
      for (let i = 0; i < ids.length; i += 1000)
        n += await this.ledger.bulkMarkTransfer(
          tenant,
          ids.slice(i, i + 1000),
          accountId,
        );
    return n;
  }

  private async validate(
    tenant: TenantContext,
    input: Partial<RuleInput>,
  ): Promise<Partial<RuleData>> {
    const out: Partial<RuleData> = {};
    if (input.match != null) {
      if (!(ruleMatches as readonly string[]).includes(input.match))
        throw fail('INVALID_RULE');
      out.match = input.match as RuleMatch;
    }
    if (input.pattern != null) {
      const p = input.pattern.trim();
      if (p === '' || p.length > MAX_PATTERN_LENGTH) throw fail('INVALID_RULE');
      out.pattern = p;
    }
    if (input.priority != null) {
      if (
        !Number.isInteger(input.priority) ||
        input.priority < 0 ||
        input.priority > 100_000
      )
        throw fail('INVALID_RULE');
      out.priority = input.priority;
    }
    if (input.categoryId != null && input.transferAccountId != null)
      throw fail('INVALID_RULE');
    if (input.transferAccountId != null) {
      if (
        !(await this.ledger.accountIds(tenant)).includes(
          input.transferAccountId,
        )
      )
        throw fail('ACCOUNT_NOT_FOUND');
      out.transferAccountId = input.transferAccountId;
      out.categoryId = null;
    }
    if (input.categoryId != null) {
      const known = (await this.ledger.categories(tenant)).some(
        (c) => c.id === input.categoryId,
      );
      if (!known) throw fail('CATEGORY_NOT_FOUND');
      out.categoryId = input.categoryId;
      out.transferAccountId = null;
    }
    return out;
  }

  async create(tenant: TenantContext, input: RuleInput): Promise<RuleView> {
    const data = (await this.validate(tenant, input)) as RuleData;
    if (!data.categoryId && !data.transferAccountId) throw fail('INVALID_RULE');
    if (data.match === 'regex' && !compilePattern(data.pattern))
      throw fail('INVALID_RULE');
    const rule = await this.repo.create(tenant.householdId, data);
    await this.applyRules(tenant);
    return rule;
  }

  async update(
    tenant: TenantContext,
    id: string,
    input: Partial<RuleInput>,
  ): Promise<RuleView> {
    const current = await this.repo.find(tenant.householdId, id);
    if (!current) throw fail('RULE_NOT_FOUND');
    const patch = await this.validate(tenant, input);
    const merged = { ...current, ...patch };
    if (merged.match === 'regex' && !compilePattern(merged.pattern))
      throw fail('INVALID_RULE');
    const rule = (await this.repo.update(tenant.householdId, id, patch))!;
    await this.applyRules(tenant);
    return rule;
  }

  async delete(tenant: TenantContext, id: string): Promise<boolean> {
    if (!(await this.repo.delete(tenant.householdId, id)))
      throw fail('RULE_NOT_FOUND');
    return true;
  }
}
