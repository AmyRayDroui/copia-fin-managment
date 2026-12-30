/** A number with exactly 2 decimals. Only this package does arithmetic on it. */
export type Money = number;

export function round2(n: number): Money {
  // toPrecision(15) strips binary noise so 1.005 * 100 rounds like a human expects.
  // Round the magnitude so halves go away from zero for both signs (-1.005 -> -1.01).
  const cents = Math.round(Number((Math.abs(n) * 100).toPrecision(15)));
  return (n < 0 ? -cents : cents) / 100 + 0; // + 0 turns -0 into 0
}

/** Sums in integer hundredths, so 0.1 + 0.2 is exactly 0.3. */
export function sum(values: Iterable<Money>): Money {
  let hundredths = 0;
  for (const v of values) hundredths += Math.round(v * 100);
  return hundredths / 100;
}

export function format(value: Money, locale: string, currency: string): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(
    value,
  );
}

/** Parses locale-formatted text ("1,234.56" in en, "1.234,56" in de) to Money. */
export function parse(text: string, locale: string): Money {
  const parts = new Intl.NumberFormat(locale).formatToParts(-12345.6);
  const group = parts.find((p) => p.type === 'group')?.value ?? ',';
  const decimal = parts.find((p) => p.type === 'decimal')?.value ?? '.';
  const normalized = text
    .replace(/[‎‏؜]/g, '')
    .replace('−', '-')
    .split(group)
    .join('')
    .split(decimal)
    .join('.')
    .replace(/[^\d.-]/g, '');
  const n = Number(normalized);
  if (normalized === '' || !Number.isFinite(n))
    throw new RangeError(`Invalid money: "${text}"`);
  return round2(n);
}

/** A money field's text -> a non-negative amount with at most 2 decimals, else undefined. */
export function parseAmount(text: string): number | undefined {
  const normalized = text.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return undefined;
  return Number(normalized);
}
