import type { RuleLike, RuleMatch } from '../shared/index.js';

export type RuleView = RuleLike;
export interface RuleData {
  match: RuleMatch;
  pattern: string;
  categoryId: string;
  priority: number;
}

/** Persistence boundary of categorization. Every method is scoped by householdId (first argument). */
export abstract class CategorizationRepository {
  /** Ordered by priority, then id. */
  abstract list(householdId: string): Promise<RuleView[]>;
  abstract find(householdId: string, id: string): Promise<RuleView | null>;
  abstract create(householdId: string, data: RuleData): Promise<RuleView>;
  abstract update(
    householdId: string,
    id: string,
    patch: Partial<RuleData>,
  ): Promise<RuleView | null>;
  abstract delete(householdId: string, id: string): Promise<boolean>;
  /** Every rule that assigns one category. Joins the caller's transaction. */
  abstract deleteByCategory(
    householdId: string,
    categoryId: string,
  ): Promise<void>;
}
