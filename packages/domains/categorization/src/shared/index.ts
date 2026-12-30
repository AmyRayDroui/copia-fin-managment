export const ruleMatches = ['contains', 'regex'] as const;
export type RuleMatch = (typeof ruleMatches)[number];

export const MAX_PATTERN_LENGTH = 200;

// Matching lives in ../server/rule-engine.ts: it needs node:vm, and this entry is bundled into the web app.

export interface RuleLike {
  id: string;
  match: RuleMatch;
  pattern: string;
  /** Exactly one of `categoryId` and `transferAccountId` is set. */
  categoryId: string | null;
  transferAccountId?: string | null;
  /** Lower runs first. */
  priority: number;
  /**
   * Built-in keywords only: `contains` must hit a whole word, or (`stem`) the start of one, so a
   * short keyword does not match inside an unrelated word.
   */
  whole?: 'word' | 'stem';
}
