import { describe, expect, it } from 'vitest';
import { neededPerMonth, progress } from './index.js';

describe('neededPerMonth', () => {
  const today = '2026-11-20';
  it.each([
    [1000, 0, '2027-02-01', 333.34], // rounded up
    [1000, 400, '2027-02-28', 200],
    [1000, 0, '2027-11-01', 83.34],
    [1000, 100.5, '2026-11-30', 899.5], // this month
    [1000, 0, '2026-01-01', 1000], // the date has passed
    [1000, 1000, '2027-02-01', 0],
    [1000, 1200, null, 0], // met, whatever the date
    [1000, 0, null, null],
    [1000, -50, '2027-01-01', 525],
  ])('target %d, saved %d, by %s: %s', (target, saved, by, expected) => {
    const needed = neededPerMonth(target, saved, by, today);
    expect(needed).toBe(expected);
  });
});

describe('progress', () => {
  it('stays between nothing and all of it', () => {
    expect([-5, 0, 50, 100, 300].map((s) => progress(100, s))).toEqual([
      0, 0, 0.5, 1, 1,
    ]);
  });
});
