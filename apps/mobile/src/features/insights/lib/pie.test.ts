import { describe, expect, it } from 'vitest';
import { arcs, geometry, SEGMENT_GAP } from './pie';

describe('geometry', () => {
  it('donut is a thin ring, pie a thick half-radius stroke that fills the disc', () => {
    const d = geometry('donut');
    const p = geometry('pie');
    expect(d.r).toBeGreaterThan(p.r);
    expect(d.strokeWidth).toBeLessThan(p.strokeWidth);
    // Pie: stroke centred at r with width 2r covers the whole disc.
    expect(p.strokeWidth).toBe(2 * p.r);
    expect(d.circumference).toBeCloseTo(2 * Math.PI * 70);
  });
});

describe('arcs', () => {
  it('splits the circumference proportionally, minus the gap, in order', () => {
    const { circumference: C } = geometry('donut');
    const [a, b, c] = arcs([50, 25, 25], 'donut');
    expect(a!.fraction).toBe(0.5);
    expect(a!.dash).toBeCloseTo(0.5 * C - SEGMENT_GAP);
    expect(a!.offset).toBeCloseTo(-SEGMENT_GAP / 2);
    expect(b!.offset).toBeCloseTo(-(0.5 * C + SEGMENT_GAP / 2));
    expect(c!.offset).toBeCloseTo(-(0.75 * C + SEGMENT_GAP / 2));
  });

  it('fractions sum to 1 and dashes never exceed the circle', () => {
    const { circumference: C } = geometry('pie');
    const result = arcs([3120, 2890, 1, 0.5], 'pie');
    expect(result.reduce((s, x) => s + x.fraction, 0)).toBeCloseTo(1);
    result.forEach((x) => expect(x.dash).toBeLessThanOrEqual(x.fraction * C));
  });

  it('never draws a negative dash for a sliver', () => {
    expect(arcs([1, 100000], 'donut')[0]!.dash).toBe(0);
  });

  it('ignores non-positive values and an empty total', () => {
    expect(arcs([-5, 10], 'donut').map((x) => x.fraction)).toEqual([0, 1]);
    expect(
      arcs([0, 0], 'donut').every((x) => x.dash === 0 && x.fraction === 0),
    ).toBe(true);
    expect(arcs([], 'pie')).toEqual([]);
  });
});
