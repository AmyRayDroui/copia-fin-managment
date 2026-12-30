import { DEFAULT_RULES, defaultRules } from './default-rules.js';
import { describe, expect, it } from 'vitest';
import type { RuleLike } from '../shared/index.js';
import { applyRule, compilePattern } from './rule-engine.js';

const categorize = (txn: { description: string }, rules: readonly RuleLike[]) =>
  applyRule({ ...txn, accountId: 'acc' }, rules).categoryId;

const rule = (over: Partial<RuleLike> & { id: string }): RuleLike => ({
  match: 'contains',
  pattern: 'x',
  categoryId: 'cat',
  priority: 10,
  ...over,
});

describe('applyRule', () => {
  const rules = [
    rule({
      id: 'a',
      pattern: 'pay',
      categoryId: null,
      transferAccountId: 'card',
    }),
    rule({ id: 'b', pattern: 'payment', priority: 20 }),
  ];
  it('marks a transfer to the account of the rule', () => {
    expect(
      applyRule({ description: 'Card payment', accountId: 'bank' }, rules),
    ).toEqual({
      categoryId: null,
      kind: 'transfer',
      counterpartAccountId: 'card',
    });
  });
  it('skips a transfer rule for the rows of its own account', () => {
    expect(
      applyRule({ description: 'Card payment', accountId: 'card' }, rules),
    ).toEqual({
      categoryId: 'cat',
      kind: 'regular',
      counterpartAccountId: null,
    });
  });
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

  it.each([
    ['בע״מ', 'בע"מ'],
    ['בע"מ', 'בע״מ'],
    ['רמי לוי', 'רמי  לוי'],
    ['רמי לוי', 'רמי\u00a0לוי'],
    ['רב־קו', 'רב-קו'],
  ])('matches %j with pattern %j (Hebrew quotes, spaces, maqaf)', (d, p) => {
    expect(
      categorize({ description: d }, [
        rule({ id: 'a', pattern: p, categoryId: 'c' }),
      ]),
    ).toBe('c');
  });

  // Built-in keywords are short, so they must hit whole words (a trailing * is a stem).
  const builtIn = defaultRules(
    Object.keys(DEFAULT_RULES).map((k) => ({ id: k, systemKey: k })),
  );
  it.each([
    ['דלק מנטה', 'transport'],
    ['תחנת דלק', 'transport'],
    ['GETT TAXI', 'transport'],
    ['הוט מובייל', 'utilities'],
    ['מסעדת הדגמה', 'dining'],
    ['קפה', 'dining'],
    ['NETFLIX.COM', 'entertainment'],
    ['כללית שירותי בריאות', 'health'],
    ['נדלקה תאורה', null],
    ['נדלן בע"מ דלקים', null],
    ['TOGETHER LTD', null],
    ['הוטל הדגמה', null],
    ['קנייה בהקפה', null],
    ['הוצאה כללית', null],
    ['תאגיד הדגמה', null],
  ])('built-in keywords: %j -> %j', (description, category) => {
    expect(categorize({ description }, builtIn)).toBe(category);
  });
  it('finds a whole word after the same letters inside another word', () => {
    expect(categorize({ description: 'נדלק דלק' }, builtIn)).toBe('transport');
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

describe('categorize: rule order across contains and regex', () => {
  it('lets a higher-priority regex beat a contains rule, and the reverse', () => {
    const regex = rule({
      id: 'r',
      match: 'regex',
      pattern: '^spar\\b',
      categoryId: 'regex',
    });
    const contains = rule({ id: 'c', pattern: 'spar', categoryId: 'contains' });
    expect(
      categorize({ description: 'Spar 12' }, [
        { ...regex, priority: 1 },
        { ...contains, priority: 2 },
      ]),
    ).toBe('regex');
    expect(
      categorize({ description: 'Spar 12' }, [
        { ...regex, priority: 2 },
        { ...contains, priority: 1 },
      ]),
    ).toBe('contains');
  });
});

describe('categorize: catastrophic regexes (user input) cannot stall the caller', () => {
  // `(a|a)*$` is not caught by the nested-quantifier filter and takes seconds on 26 characters,
  // and doubles for every 2 more. The description is as attacker-controlled as the rule.
  const bad = (id: string, priority: number) =>
    rule({
      id,
      match: 'regex',
      pattern: '(a|a)*$',
      categoryId: 'bad',
      priority,
    });
  const evil = `${'a'.repeat(40)}!`;
  const took = (fn: () => unknown) => {
    const t = performance.now();
    fn();
    return performance.now() - t;
  };

  it('passes the cheap filter, so only the time budget protects the worker', () => {
    expect(compilePattern('(a|a)*$')).toBeInstanceOf(RegExp);
  });

  it('gives up on the slow rule, never matches it, and answers within the budget', () => {
    let result: string | null = 'unset';
    const ms = took(() => {
      result = categorize({ description: evil }, [bad('slow', 1)]);
    });
    expect(result).toBeNull();
    // Budget 100 ms + one 50 ms probe; a plain RegExp.test would run for about half an hour.
    expect(ms).toBeLessThan(2000);
  });

  it('keeps the other rules working, in order, when one is too slow', () => {
    const rules = [
      bad('b1', 1),
      rule({
        id: 'ok',
        match: 'regex',
        pattern: '^a+!$',
        categoryId: 'good',
        priority: 2,
      }),
      rule({ id: 'c', pattern: 'aaa', categoryId: 'contains', priority: 3 }),
    ];
    expect(categorize({ description: `${'a'.repeat(41)}!` }, rules)).toBe(
      'good',
    );
  });

  it('retires the slow rule: the next row does not pay for it again', () => {
    const rules = [
      bad('slow2', 1),
      rule({ id: 'c', pattern: 'zzz', categoryId: 'z', priority: 2 }),
    ];
    // Same pattern as above, already retired in this process, so it costs no probe at all.
    const ms = took(() => {
      for (let i = 0; i < 20; i++)
        expect(
          categorize({ description: `${'a'.repeat(30 + i)}! zzz` }, rules),
        ).toBe('z');
    });
    expect(ms).toBeLessThan(500);
  });

  it('does not run regexes that cannot outrank a contains hit', () => {
    const rules = [
      rule({ id: 'c', pattern: 'aaa', categoryId: 'contains', priority: 1 }),
      bad('late', 2),
    ];
    expect(took(() => categorize({ description: evil }, rules))).toBeLessThan(
      50,
    );
    expect(categorize({ description: evil }, rules)).toBe('contains');
  });
});
