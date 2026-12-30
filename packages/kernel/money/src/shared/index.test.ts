import { describe, expect, it } from 'vitest';
import { parseAmount } from './index.js';

describe('parseAmount', () => {
  it('takes up to 2 decimals, with a point or a comma', () => {
    expect(parseAmount('1500')).toBe(1500);
    expect(parseAmount(' 12.5 ')).toBe(12.5);
    expect(parseAmount('12,25')).toBe(12.25);
    for (const bad of ['', '-5', '1.234', 'abc', '1e3'])
      expect(parseAmount(bad)).toBeUndefined();
  });
});
