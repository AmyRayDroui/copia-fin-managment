import { describe, expect, it } from 'vitest';
import { niceMax, TREND_VIEW, trendGeometry } from './trend';

const trend = [
  { month: '2026-01', income: 18400, expense: 12000 },
  { month: '2026-02', income: 18400, expense: 14000 },
  { month: '2026-03', income: 21200, expense: 0 },
];

describe('niceMax', () => {
  it('rounds up to 1/2/2.5/5/10 steps', () => {
    expect(niceMax(21200)).toBe(25000);
    expect(niceMax(18400)).toBe(20000);
    expect(niceMax(4100)).toBe(5000);
    expect(niceMax(10000)).toBe(10000);
    expect(niceMax(0.3)).toBe(0.5);
  });
  it('is 1 for nothing', () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(-3)).toBe(1);
    expect(niceMax(NaN)).toBe(1);
  });
});

describe('trendGeometry', () => {
  const ltr = trendGeometry(trend, '2026-02', false);
  const rtl = trendGeometry(trend, '2026-02', true);

  it('draws a bar pair per month and flags the selected one', () => {
    expect(ltr.bars.map((b) => b.selected)).toEqual([false, true, false]);
    expect(ltr.gridY).toHaveLength(3);
  });

  it('bar heights scale with value and a zero month has no expense bar', () => {
    const [jan, , mar] = ltr.bars;
    expect(jan!.income.height).toBeGreaterThan(jan!.expense.height);
    expect(mar!.expense.height).toBe(0);
    expect(jan!.income.y + jan!.income.height).toBeCloseTo(ltr.gridY[0]!);
  });

  it('mirrors the time axis in RTL: oldest month at the end side', () => {
    const { width } = TREND_VIEW;
    expect(ltr.bars[0]!.labelX).toBeLessThan(ltr.bars[2]!.labelX);
    expect(rtl.bars[0]!.labelX).toBeGreaterThan(rtl.bars[2]!.labelX);
    ltr.bars.forEach((b, i) =>
      expect(b.labelX + rtl.bars[i]!.labelX).toBeCloseTo(width),
    );
  });

  it('copes with no data and negative values', () => {
    expect(trendGeometry([], '2026-01', false).bars).toEqual([]);
    const neg = trendGeometry(
      [{ month: 'm', income: -5, expense: 0 }],
      'm',
      false,
    );
    expect(neg.bars[0]!.income.height).toBe(0);
  });
});
