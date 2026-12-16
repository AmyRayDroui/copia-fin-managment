import type { RulesQuery } from '@hl/categorization/client';

export type Rule = RulesQuery['rules'][number];

/** Lowest number first: the order rules are applied in; ties by id (as the server does). */
export const sortRules = (rules: readonly Rule[]) =>
  [...rules].sort(
    (a, b) => a.priority - b.priority || a.id.localeCompare(b.id),
  );

export const MAX_PRIORITY = 100_000;

/**
 * Priority updates that move a rule one place up or down the order. Distinct neighbours trade
 * priorities; tied ones are separated. Empty when the rule is already first / last.
 */
export function movePriority(
  rules: readonly Rule[],
  id: string,
  direction: 'up' | 'down',
): { id: string; priority: number }[] {
  const sorted = sortRules(rules);
  const at = sorted.findIndex((r) => r.id === id);
  const other = sorted[direction === 'up' ? at - 1 : at + 1];
  const rule = sorted[at];
  if (!rule || !other) return [];
  if (rule.priority !== other.priority)
    return [
      { id: rule.id, priority: other.priority },
      { id: other.id, priority: rule.priority },
    ];
  const base = rule.priority;
  const [first, second] = direction === 'up' ? [rule, other] : [other, rule];
  if (base + 1 > MAX_PRIORITY) return [];
  return [
    { id: first.id, priority: base },
    { id: second.id, priority: base + 1 },
  ];
}

/** The next free-ish priority for a new rule: after the last one, in steps of 10. */
export const nextPriority = (rules: readonly Rule[]) =>
  Math.min(MAX_PRIORITY, Math.max(0, ...rules.map((r) => r.priority)) + 10);
