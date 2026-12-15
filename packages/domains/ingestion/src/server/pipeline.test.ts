import { describe, expect, it } from 'vitest';
import { cleanText, dedupeKeys, normalize } from './pipeline.js';

const raw = (
  row: number,
  description: string,
  amount = -1,
  date = '2026-03-05',
) => ({
  row,
  date,
  amount,
  description,
});

describe('normalize', () => {
  it('collapses whitespace, strips bidi marks, rounds to 2 decimals', () => {
    const { rows, errors } = normalize([raw(2, '‏  Cafe   Roma‎ ', -12.345)]);
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({
      description: 'Cafe Roma',
      key: 'cafe roma',
      amount: -12.35,
    });
    expect(cleanText('a  b')).toBe('a b');
  });

  it('turns unusable rows into row errors', () => {
    const { rows, errors } = normalize([
      raw(2, '‏ '),
      raw(3, 'x', Number.NaN),
      raw(4, 'x', 1e12),
      raw(5, 'ok'),
    ]);
    expect(rows.map((r) => r.row)).toEqual([5]);
    expect(errors).toEqual([
      { row: 2, code: 'ROW_MISSING_DESCRIPTION' },
      { row: 3, code: 'ROW_INVALID_AMOUNT' },
      { row: 4, code: 'ROW_INVALID_AMOUNT' },
    ]);
  });
});

describe('dedupeKeys', () => {
  const rows = (...d: string[]) =>
    normalize(d.map((x, i) => raw(i + 2, x))).rows;

  it('gives two identical same-day purchases different keys', () => {
    const keys = dedupeKeys('acc', rows('Cafe', 'Cafe', 'Cafe'));
    expect(new Set(keys).size).toBe(3);
  });

  it('is stable across runs and ignores case/spacing of the description', () => {
    expect(dedupeKeys('acc', rows('Cafe  Roma'))).toEqual(
      dedupeKeys('acc', rows('cafe roma')),
    );
  });

  it('depends on account, date, amount (toFixed(2)) and description', () => {
    const base = dedupeKeys('acc', rows('x'))[0];
    expect(dedupeKeys('other', rows('x'))[0]).not.toBe(base);
    expect(dedupeKeys('acc', rows('y'))[0]).not.toBe(base);
    const moved = normalize([raw(2, 'x', -1, '2026-03-06')]).rows;
    expect(dedupeKeys('acc', moved)[0]).not.toBe(base);
    const a = normalize([raw(2, 'x', -1)]).rows;
    const b = normalize([raw(2, 'x', -1.0)]).rows;
    expect(dedupeKeys('acc', a)).toEqual(dedupeKeys('acc', b));
    expect(base).toMatch(/^[0-9a-f]{40}$/);
  });
});
