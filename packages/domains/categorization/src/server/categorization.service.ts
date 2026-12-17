import { LedgerService } from '@hl/ledger/server';
import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import {
  MAX_PATTERN_LENGTH,
  ruleMatches,
  type RuleMatch,
} from '../shared/index.js';
import {
  CategorizationRepository,
  type RuleData,
  type RuleView,
} from './categorization.repository.js';
import { compilePattern } from './rule-engine.js';

const fail = (code: string) => new GraphQLError(code, { extensions: { code } });

export interface RuleInput {
  match: string;
  pattern: string;
  categoryId: string;
  priority: number;
}

@Injectable()
export class CategorizationService {
  constructor(
    @Inject(CategorizationRepository)
    private readonly repo: CategorizationRepository,
    @Inject(LedgerService) private readonly ledger: LedgerService,
  ) {}

  list(tenant: TenantContext): Promise<RuleView[]> {
    return this.repo.list(tenant.householdId);
  }

  /**
   * For the import pipeline: the household's rules, minus those pointing at a category that
   * no longer exists (so one stale rule cannot fail a whole import).
   */
  async activeRules(tenant: TenantContext): Promise<RuleView[]> {
    const [rules, categories] = await Promise.all([
      this.list(tenant),
      this.ledger.categories(tenant),
    ]);
    const ids = new Set(categories.map((c) => c.id));
    return rules.filter((r) => ids.has(r.categoryId));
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
    if (input.categoryId != null) {
      const known = (await this.ledger.categories(tenant)).some(
        (c) => c.id === input.categoryId,
      );
      if (!known) throw fail('CATEGORY_NOT_FOUND');
      out.categoryId = input.categoryId;
    }
    return out;
  }

  async create(tenant: TenantContext, input: RuleInput): Promise<RuleView> {
    const data = (await this.validate(tenant, input)) as RuleData;
    if (data.match === 'regex' && !compilePattern(data.pattern))
      throw fail('INVALID_RULE');
    return this.repo.create(tenant.householdId, data);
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
    return (await this.repo.update(tenant.householdId, id, patch))!;
  }

  async delete(tenant: TenantContext, id: string): Promise<boolean> {
    if (!(await this.repo.delete(tenant.householdId, id)))
      throw fail('RULE_NOT_FOUND');
    return true;
  }
}
