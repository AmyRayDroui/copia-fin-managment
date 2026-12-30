import { describe, expect, it } from 'vitest';
import {
  movePriority,
  nextPriority,
  parseTarget,
  ruleTarget,
  sortRules,
  type Rule,
} from './rules';

const rule = (id: string, priority: number): Rule => ({
  id,
  match: 'contains',
  pattern: id,
  categoryId: 'c',
  transferAccountId: null,
  priority,
});

describe('rule order', () => {
  it('sorts lowest priority first, ties by id, without mutating', () => {
    const rules = [rule('b', 5), rule('c', 1), rule('a', 5)];
    expect(sortRules(rules).map((r) => r.id)).toEqual(['c', 'a', 'b']);
    expect(rules[0]!.id).toBe('b');
  });

  it('moving trades priorities with the neighbour', () => {
    const rules = [rule('a', 10), rule('b', 20), rule('c', 30)];
    expect(movePriority(rules, 'b', 'up')).toEqual([
      { id: 'b', priority: 10 },
      { id: 'a', priority: 20 },
    ]);
    expect(movePriority(rules, 'b', 'down')).toEqual([
      { id: 'b', priority: 30 },
      { id: 'c', priority: 20 },
    ]);
  });

  it('separates tied priorities so the move is visible', () => {
    const rules = [rule('a', 10), rule('b', 10)];
    expect(movePriority(rules, 'b', 'up')).toEqual([
      { id: 'b', priority: 10 },
      { id: 'a', priority: 11 },
    ]);
    expect(movePriority(rules, 'a', 'down')).toEqual([
      { id: 'b', priority: 10 },
      { id: 'a', priority: 11 },
    ]);
  });

  it('does nothing at the ends, for an unknown rule, or when there is no room above the cap', () => {
    const rules = [rule('a', 10), rule('b', 20)];
    expect(movePriority(rules, 'a', 'up')).toEqual([]);
    expect(movePriority(rules, 'b', 'down')).toEqual([]);
    expect(movePriority(rules, 'zzz', 'up')).toEqual([]);
    expect(
      movePriority([rule('a', 100_000), rule('b', 100_000)], 'b', 'up'),
    ).toEqual([]);
  });

  it('suggests a priority after the last rule, capped', () => {
    expect(nextPriority([])).toBe(10);
    expect(nextPriority([rule('a', 10), rule('b', 40)])).toBe(50);
    expect(nextPriority([rule('a', 100_000)])).toBe(100_000);
  });
});

describe('rule target', () => {
  it('goes to the form and back', () => {
    const base = rule('a', 1);
    const toAccount = {
      ...base,
      categoryId: null,
      transferAccountId: 'a:1',
    };
    expect(parseTarget(ruleTarget(base))).toEqual({
      categoryId: base.categoryId,
    });
    expect(parseTarget(ruleTarget(toAccount))).toEqual({
      transferAccountId: 'a:1',
    });
    expect(ruleTarget(undefined)).toBe('');
    expect(parseTarget('')).toBeUndefined();
    expect(parseTarget('category:')).toBeUndefined();
  });
});
