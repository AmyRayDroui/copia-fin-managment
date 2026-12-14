import { graphql, GraphQLObjectType, GraphQLSchema } from 'graphql';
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
