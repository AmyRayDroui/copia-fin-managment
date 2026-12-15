import { round2, type Money } from '@hl/money';

/** The one Prisma Decimal -> Money conversion (SPEC §6): used by repositories only. */
export function toMoney(value: { toString(): string }): Money {
  return round2(Number(value.toString()));
}
