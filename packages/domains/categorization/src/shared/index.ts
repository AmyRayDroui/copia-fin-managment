export const ruleMatches = ['contains', 'regex'] as const;
export type RuleMatch = (typeof ruleMatches)[number];

export const MAX_PATTERN_LENGTH = 200;

// Matching lives in ../server/rule-engine.ts: it needs node:vm, and this entry is bundled into the web app.

export interface RuleLike {
  id: string;
  match: RuleMatch;
  pattern: string;
  categoryId: string;
  /** Lower runs first. */
  priority: number;
}
