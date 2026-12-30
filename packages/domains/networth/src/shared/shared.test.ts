import { describe, expect, it } from 'vitest';
import {
  isDebt,
  lineChart,
  monthEnd,
  monthsBetween,
  monthsOld,
  netWorthPoint,
  valueOn,
  type Valued,
} from './index.js';

const flat: Valued = {
  kind: 'property',
  closedOn: null,
  valuations: [
    { date: '2026-03-10', value: 1_500_000 },
    { date: '2026-01-31', value: 1_400_000 },
  ],
};

describe('months', () => {
  it('lists them across a year, and knows their last day', () => {
    expect(monthsBetween('2026-11', '2027-02')).toEqual([
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
    expect(monthsBetween('2026-02', '2026-01')).toEqual([]);
    expect(['2026-02', '2028-02', '2026-12-05'].map(monthEnd)).toEqual([
      '2026-02-28',
      '2028-02-29',
      '2026-12-31',
    ]);
  });
});

describe('monthsOld', () => {
  it('counts whole months, never below zero', () => {
    const old = (day: string) => monthsOld(day, '2027-02-10');
    expect(
      ['2027-02-01', '2027-03-01', '2027-01-31', '2026-02-28'].map(old),
    ).toEqual([0, 0, 1, 12]);
  });
});

describe('lineChart', () => {
  it('has round gridlines around the line, and spreads the points', () => {
    const { ticks, points } = lineChart([1_410_000, 1_455_000, 1_480_000]);
    expect(ticks.map((t) => t.value)).toEqual([
      1_400_000, 1_450_000, 1_500_000,
    ]);
    expect(ticks.map((t) => t.y)).toEqual([100, 50, 0]);
    expect(points.map((p) => p.x)).toEqual([0, 50, 100]);
    expect(points.map((p) => Math.round(p.y))).toEqual([90, 45, 20]);
  });

  it.each([
    ['one point', [500]],
    ['a flat line', [500, 500]],
    ['zero', [0, 0]],
    ['below zero', [-300, 120.55]],
    ['cents', [0.01, 0.02]],
  ])('keeps %s inside the plot', (_name, values) => {
    const { ticks, points } = lineChart(values);
    expect(ticks.length).toBeGreaterThanOrEqual(2);
    expect(ticks.length).toBeLessThanOrEqual(4);
    for (const { x, y } of points) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(100);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(100);
    }
  });
});

describe('valueOn', () => {
  it('uses the latest valuation on or before the day', () => {
    expect(valueOn(flat, '2026-01-30')).toBeUndefined();
    expect(valueOn(flat, '2026-01-31')).toBe(1_400_000);
    expect(valueOn(flat, '2026-02-28')).toBe(1_400_000); // none that month
    expect(valueOn(flat, '2026-12-31')).toBe(1_500_000);
  });

  it('stops counting on the day it is closed', () => {
    const sold = { ...flat, closedOn: '2026-05-31' };
    expect(valueOn(sold, '2026-05-30')).toBe(1_500_000);
    expect(valueOn(sold, '2026-05-31')).toBeUndefined();
  });
});

describe('netWorthPoint', () => {
  it('counts what is below zero, and loans, as debts, to the cent', () => {
    expect(isDebt('mortgage')).toBe(true);
    expect(isDebt('pension')).toBe(false);
    expect(
      netWorthPoint(
        '2026-04',
        [1000.1, -250.2, 0],
        [
          flat,
          {
            kind: 'mortgage',
            closedOn: null,
            valuations: [{ date: '2026-04-01', value: 900_000.05 }],
          },
        ],
      ),
    ).toEqual({
      month: '2026-04',
      assets: 1_501_000.1,
      debts: 900_250.25,
      net: 600_749.85,
    });
  });
});
