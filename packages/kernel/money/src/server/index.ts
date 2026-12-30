import { GraphQLError, GraphQLScalarType, Kind } from 'graphql';
import { round2, type Money } from '../shared/index.js';

function check(value: unknown): Money {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    round2(value) !== value
  ) {
    throw new GraphQLError('Money must be a number with at most 2 decimals');
  }
  return value;
}

export const MoneyScalar = new GraphQLScalarType<Money, number>({
  name: 'Money',
  description: 'A number with exactly 2 decimals',
  serialize: check,
  parseValue: check,
  parseLiteral(ast) {
    if (ast.kind !== Kind.INT && ast.kind !== Kind.FLOAT) {
      throw new GraphQLError('Money must be a number');
    }
    return check(Number(ast.value));
  },
});

/** The one Prisma Decimal -> Money conversion (SPEC §6): used by repositories only. */
export function toMoney(value: { toString(): string }): Money {
  return round2(Number(value.toString()));
}
