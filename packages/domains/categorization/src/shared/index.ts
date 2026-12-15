export const ruleMatches = ['contains', 'regex'] as const;
export type RuleMatch = (typeof ruleMatches)[number];

export const MAX_PATTERN_LENGTH = 200;

export interface RuleLike {
  id: string;
  match: RuleMatch;
  pattern: string;
  categoryId: string;
  /** Lower runs first. */
  priority: number;
}

// Strip bidi marks (common in Hebrew bank exports), compose, and fold case (a no-op for Hebrew).
const norm = (s: string) =>
  s
    .replace(/[‎‏‪-‮]/g, '')
    .normalize('NFC')
    .toLowerCase();

// Nested quantifiers like (a+)+ can backtrack catastrophically; rules are user input.
const NESTED_QUANTIFIER = /\([^)]*[+*][^)]*\)[+*{]/;

const compiled = new Map<string, RegExp | null>();

/** Compiles a user regex (case-insensitive, unicode); null when invalid, too long or risky. */
export function compilePattern(pattern: string): RegExp | null {
  if (pattern.length === 0 || pattern.length > MAX_PATTERN_LENGTH) return null;
  if (NESTED_QUANTIFIER.test(pattern)) return null;
  const cached = compiled.get(pattern);
  if (cached !== undefined) return cached;
  let re: RegExp | null;
  try {
    re = new RegExp(pattern, 'iu');
  } catch {
    re = null;
  }
  if (compiled.size > 1000) compiled.clear();
  compiled.set(pattern, re);
  return re;
}

function matches(rule: RuleLike, description: string): boolean {
  if (rule.match === 'contains') {
    const needle = norm(rule.pattern).trim();
    return needle !== '' && description.includes(needle);
  }
  return compilePattern(rule.pattern)?.test(description) ?? false;
}

/**
 * Pure rule engine: the categoryId of the first matching rule in priority order
 * (lower `priority` first, ties by `id`), or null when nothing matches.
 * An invalid regex never matches.
 */
export function categorize(
  txn: { description: string },
  rules: readonly RuleLike[],
): string | null {
  const description = norm(txn.description);
  const ordered = [...rules].sort(
    (a, b) => a.priority - b.priority || a.id.localeCompare(b.id),
  );
  return ordered.find((r) => matches(r, description))?.categoryId ?? null;
}
