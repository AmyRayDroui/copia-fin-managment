import { describe, expect, it } from 'vitest';
import { buildSlices, MAX_SLICES } from './slices';

const exp = (categoryId: string | null, total: number) => ({
  categoryId,
  kind: 'expense',
  total,
});

describe('buildSlices', () => {
  it('keeps spending categories only, largest first, with distinct colours and budgets', () => {
    const slices = buildSlices(
      [
        exp('a', 100),
        { categoryId: 's', kind: 'income', total: 5000 },
        exp('b', 300),
        exp('refunded', -20),
        exp('zero', 0),
      ],
      [{ categoryId: 'b', planned: 250 }],
    );
    expect(slices.map((s) => s.key)).toEqual(['b', 'a']);
    expect(slices.map((s) => s.color)).toEqual([0, 1]);
    expect(slices[0]).toMatchObject({
      amount: 300,
      planned: 250,
      isOther: false,
    });
    expect(slices[1]!.planned).toBeNull();
    expect(slices.reduce((s, x) => s + x.fraction, 0)).toBeCloseTo(1);
  });

  it('labels uncategorised spending and gives it no budget', () => {
    const [slice] = buildSlices([exp(null, 10)], []);
    expect(slice).toMatchObject({
      key: 'uncategorized',
      categoryId: null,
      planned: null,
    });
  });

  it('is empty when nothing was spent', () => {
    expect(buildSlices([], [])).toEqual([]);
    expect(buildSlices([exp('a', -5)], [])).toEqual([]);
  });

  it('shows exactly MAX_SLICES categories without merging', () => {
    const rows = Array.from({ length: MAX_SLICES }, (_, i) =>
      exp(`c${i}`, 100 - i),
    );
    const slices = buildSlices(rows, []);
    expect(slices).toHaveLength(MAX_SLICES);
    expect(slices.some((s) => s.isOther)).toBe(false);
  });

  it('merges the tail beyond the palette into "Other", summing amounts and budgets', () => {
    const rows = Array.from({ length: 8 }, (_, i) =>
      exp(`c${i}`, 800 - i * 100),
    ); // 800..100
    const slices = buildSlices(rows, [
      { categoryId: 'c5', planned: 10 },
      { categoryId: 'c7', planned: 5 },
    ]);
    expect(slices).toHaveLength(MAX_SLICES);
    const other = slices.at(-1)!;
    expect(other).toMatchObject({
      key: 'other',
      isOther: true,
      color: MAX_SLICES - 1,
    });
    expect(other.amount).toBe(300 + 200 + 100); // c5, c6, c7
    expect(other.planned).toBe(15);
    expect(slices.reduce((s, x) => s + x.fraction, 0)).toBeCloseTo(1);
  });

  it('"Other" has no budget when none of its members has one (uncategorised included)', () => {
    const rows = [
      ...Array.from({ length: 5 }, (_, i) => exp(`c${i}`, 1000 - i)),
      exp(null, 20),
      exp('tail', 10),
    ];
    expect(buildSlices(rows, []).at(-1)).toMatchObject({
      isOther: true,
      planned: null,
    });
  });
});
