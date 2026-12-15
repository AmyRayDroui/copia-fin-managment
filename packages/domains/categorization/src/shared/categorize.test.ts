import { describe, expect, it } from 'vitest';
import { categorize, compilePattern, type RuleLike } from './index.js';

const rule = (over: Partial<RuleLike> & { id: string }): RuleLike => ({
  match: 'contains',
  pattern: 'x',
  categoryId: 'cat',
  priority: 10,
  ...over,
});

describe('categorize', () => {
  it('returns null when nothing matches or there are no rules', () => {
    expect(categorize({ description: 'Rami Levy' }, [])).toBeNull();
    expect(
      categorize({ description: 'Rami Levy' }, [
        rule({ id: 'a', pattern: 'shufersal' }),
      ]),
    ).toBeNull();
  });

  it('matches contains case-insensitively', () => {
    const rules = [rule({ id: 'a', pattern: 'netflix', categoryId: 'ent' })];
    expect(categorize({ description: 'NETFLIX.COM 8.99' }, rules)).toBe('ent');
  });

  it('applies the lowest priority number first, regardless of array order', () => {
    const rules = [
      rule({ id: 'a', pattern: 'super', categoryId: 'late', priority: 20 }),
      rule({ id: 'b', pattern: 'super', categoryId: 'early', priority: 5 }),
    ];
    expect(categorize({ description: 'Super-Pharm' }, rules)).toBe('early');
  });

  it('breaks priority ties by id and does not mutate the input', () => {
    const rules = [
      rule({ id: 'b', pattern: 'a', categoryId: 'B' }),
      rule({ id: 'a', pattern: 'a', categoryId: 'A' }),
    ];
    expect(categorize({ description: 'a' }, rules)).toBe('A');
    expect(rules.map((r) => r.id)).toEqual(['b', 'a']);
  });

  it('falls through to a later rule when an earlier one does not match', () => {
    const rules = [
      rule({ id: 'a', pattern: 'zzz', priority: 1 }),
      rule({ id: 'b', pattern: 'cafe', categoryId: 'dining', priority: 2 }),
    ];
    expect(categorize({ description: 'Cafe Roma' }, rules)).toBe('dining');
  });

  it('matches Hebrew text, ignoring bidi marks and surrounding spaces', () => {
    const rules = [
      rule({ id: 'a', pattern: ' שופרסל ', categoryId: 'groceries' }),
      rule({
        id: 'b',
        match: 'regex',
        pattern: '^קפה\\s+\\p{L}+',
        categoryId: 'dining',
      }),
    ];
    expect(categorize({ description: '‏שופרסל דיל רמת גן' }, rules)).toBe(
      'groceries',
    );
    expect(categorize({ description: 'קפה גרג תל אביב' }, rules)).toBe(
      'dining',
    );
    expect(categorize({ description: 'מכולת' }, rules)).toBeNull();
  });

  it('supports regex rules, case-insensitive', () => {
    const rules = [
      rule({ id: 'a', match: 'regex', pattern: '^uber\\b.*trip$' }),
    ];
    expect(categorize({ description: 'UBER   BV Trip' }, rules)).toBe('cat');
    expect(categorize({ description: 'Lyft uber trip' }, rules)).toBeNull();
  });

  it('never matches on an empty contains pattern or an invalid regex', () => {
    expect(
      categorize({ description: 'anything' }, [
        rule({ id: 'a', pattern: '   ' }),
        rule({ id: 'b', match: 'regex', pattern: '(' }),
      ]),
    ).toBeNull();
  });
});

describe('compilePattern', () => {
  it('rejects empty, oversized, invalid and nested-quantifier patterns', () => {
    expect(compilePattern('')).toBeNull();
    expect(compilePattern('a'.repeat(201))).toBeNull();
    expect(compilePattern('[')).toBeNull();
    expect(compilePattern('(a+)+$')).toBeNull();
    expect(compilePattern('^abc$')).toBeInstanceOf(RegExp);
  });

  it('caches compiled patterns', () => {
    expect(compilePattern('^cache$')).toBe(compilePattern('^cache$'));
  });

  it('drops the cache when it grows too large', () => {
    for (let i = 0; i < 1100; i++) compilePattern(`p${i}`);
    expect(compilePattern('p1099')).toBeInstanceOf(RegExp);
  });
});
