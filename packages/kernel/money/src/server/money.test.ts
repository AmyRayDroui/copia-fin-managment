import {
  graphql,
  GraphQLError,
  GraphQLObjectType,
  GraphQLSchema,
  Kind,
  parseValue,
} from 'graphql';
import { describe, expect, it } from 'vitest';
import { format, parse, round2, sum } from '../shared/index.js';
import { MoneyScalar } from './index.js';

describe('money', () => {
  it('sums 0.1 + 0.2 exactly', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(sum([0.1, 0.2])).toBe(0.3);
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(round2(1.005)).toBe(1.01);
  });

  it('sums 10k rows equal to the integer-hundredths sum', () => {
    let seed = 42;
    const cents = Array.from({ length: 10_000 }, () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return (seed % 2_000_000) - 1_000_000;
    });
    const expected = cents.reduce((a, b) => a + b, 0);
    expect(sum(cents.map((c) => c / 100))).toBe(expected / 100);
  });

  it('formats en and he', () => {
    expect(format(1234.5, 'en', 'USD')).toBe('$1,234.50');
    expect(format(-12.34, 'he', 'ILS')).toMatch(/12\.34/);
    expect(format(1234.5, 'he', 'ILS')).toContain('₪');
  });

  it('parses locale-formatted text', () => {
    expect(parse('1,234.56', 'en')).toBe(1234.56);
    expect(parse('1.234,56', 'de')).toBe(1234.56);
    expect(parse('-$12.30', 'en')).toBe(-12.3);
    expect(() => parse('abc', 'en')).toThrow();
  });

  it('scalar serializes as float and rejects > 2 decimals', async () => {
    const schema = new GraphQLSchema({
      query: new GraphQLObjectType({
        name: 'Query',
        fields: {
          echo: {
            type: MoneyScalar,
            args: { v: { type: MoneyScalar } },
            resolve: (_, { v }: { v: number }) => v,
          },
        },
      }),
    });
    expect(
      (await graphql({ schema, source: '{ echo(v: 12.34) }' })).data,
    ).toEqual({ echo: 12.34 });
    expect(
      (await graphql({ schema, source: '{ echo(v: 12.345) }' })).errors,
    ).toBeDefined();
    const withVar = 'query($v: Money) { echo(v: $v) }';
    expect(
      (
        await graphql({
          schema,
          source: withVar,
          variableValues: { v: 0.1 + 0.2 },
        })
      ).errors,
    ).toBeDefined();
  });
});

describe('round2', () => {
  it.each([
    [0, 0],
    [1.004, 1],
    [1.006, 1.01],
    [2.675, 2.68],
    [1.005, 1.01],
    [-1.006, -1.01],
    [-1.004, -1],
    [123456789.995, 123456790],
    [1e15, 1e15],
    [9_999_999_999_999.99, 9_999_999_999_999.99],
  ])('round2(%s) = %s', (input, expected) => {
    expect(round2(input)).toBe(expected);
  });

  it('rounds half-cents away from zero for both signs, and never returns -0', () => {
    expect(round2(-1.005)).toBe(-1.01);
    expect(round2(1.005)).toBe(1.01);
    expect(round2(-0.005)).toBe(-0.01);
    expect(round2(0.005)).toBe(0.01);
    expect(Object.is(round2(-0.001), 0)).toBe(true);
  });

  it('loses precision beyond 15 significant digits (documented limit)', () => {
    expect(round2(Number.MAX_SAFE_INTEGER)).not.toBe(Number.MAX_SAFE_INTEGER);
  });

  it('is idempotent', () => {
    for (const v of [0.1 + 0.2, 1.005, -3.333, 99999.995]) {
      expect(round2(round2(v))).toBe(round2(v));
    }
  });

  it('propagates NaN and Infinity instead of hiding them', () => {
    expect(round2(NaN)).toBeNaN();
    expect(round2(Infinity)).toBe(Infinity);
    expect(round2(-Infinity)).toBe(-Infinity);
  });
});

describe('sum', () => {
  it('is 0 for an empty iterable', () => {
    expect(sum([])).toBe(0);
  });

  it('accepts any iterable and negatives', () => {
    expect(sum(new Set([1.1, 2.2, -0.3]))).toBe(3);
    expect(
      sum(
        (function* () {
          yield 0.1;
          yield 0.2;
        })(),
      ),
    ).toBe(0.3);
    expect(sum([-0.1, -0.2])).toBe(-0.3);
  });

  it('propagates NaN', () => {
    expect(sum([1, NaN])).toBeNaN();
  });
});

describe('format', () => {
  it('formats zero, negatives and large values', () => {
    expect(format(0, 'en', 'USD')).toBe('$0.00');
    expect(format(-0.5, 'en', 'USD')).toBe('-$0.50');
    expect(format(1234567890.12, 'en', 'USD')).toBe('$1,234,567,890.12');
  });

  it('rejects an invalid currency code', () => {
    expect(() => format(1, 'en', 'nope')).toThrow(RangeError);
  });
});

describe('parse', () => {
  it('parses Hebrew-locale text, with or without bidi marks and symbol', () => {
    expect(parse('1,234.56', 'he')).toBe(1234.56);
    expect(parse('\u200E-1,234.56', 'he')).toBe(-1234.56);
    expect(parse('\u200F₪1,234.50\u200F', 'he')).toBe(1234.5);
    expect(parse(format(-9876.54, 'he', 'ILS'), 'he')).toBe(-9876.54);
  });

  it('accepts the unicode minus sign', () => {
    expect(parse('\u221212.50', 'en')).toBe(-12.5);
  });

  it('rounds to 2 decimals', () => {
    expect(parse('1.005', 'en')).toBe(1.01);
    expect(parse('0.1', 'en')).toBe(0.1);
  });

  it('round-trips format output in several locales', () => {
    for (const locale of ['en', 'de', 'he', 'fr']) {
      expect(parse(format(1234567.89, locale, 'EUR'), locale)).toBe(1234567.89);
    }
  });

  it.each(['', '   ', 'abc', '-', '.', '1.2.3', '$', 'Infinity', '--5'])(
    'throws RangeError on bad input %j',
    (text) => {
      expect(() => parse(text, 'en')).toThrow(RangeError);
    },
  );

  it('includes the offending text in the error', () => {
    expect(() => parse('xyz', 'en')).toThrow('Invalid money: "xyz"');
  });
});

describe('MoneyScalar', () => {
  it('has the expected name', () => {
    expect(MoneyScalar.name).toBe('Money');
  });

  it.each([12.34, 0, -5.5, 1e9])('serializes %s', (v) => {
    expect(MoneyScalar.serialize(v)).toBe(v);
    expect(MoneyScalar.parseValue(v)).toBe(v);
  });

  it.each([
    NaN,
    Infinity,
    -Infinity,
    1.234,
    '12.34',
    null,
    undefined,
    {},
    true,
  ])('rejects %j', (v) => {
    expect(() => MoneyScalar.serialize(v)).toThrow(GraphQLError);
    expect(() => MoneyScalar.parseValue(v)).toThrow(GraphQLError);
  });

  it('parses INT and FLOAT literals, rejects others', () => {
    const lit = (src: string) => parseValue(src);
    expect(MoneyScalar.parseLiteral(lit('5'), undefined)).toBe(5);
    expect(MoneyScalar.parseLiteral(lit('-5.25'), undefined)).toBe(-5.25);
    expect(() => MoneyScalar.parseLiteral(lit('5.255'), undefined)).toThrow(
      /2 decimals/,
    );
    for (const src of ['"5"', 'true', 'null', 'FOO']) {
      const ast = lit(src);
      expect(ast.kind).not.toBe(Kind.INT);
      expect(() => MoneyScalar.parseLiteral(ast, undefined)).toThrow(
        'Money must be a number',
      );
    }
  });
});
