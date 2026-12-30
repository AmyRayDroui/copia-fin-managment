import { describe, expect, it } from 'vitest';
import {
  EMPTY_FILTERS,
  fromSearch,
  hasFilters,
  invalidRange,
  PAGE_SIZE,
  toFilter,
  toVariables,
} from './filters';

describe('toFilter / toVariables', () => {
  it('sends no filter at all when nothing is set', () => {
    expect(toFilter(EMPTY_FILTERS)).toBeUndefined();
    expect(toFilter({ ...EMPTY_FILTERS, text: '   ' })).toBeUndefined();
    expect(toVariables(EMPTY_FILTERS)).toEqual({
      filter: undefined,
      first: PAGE_SIZE,
    });
  });

  it('maps every field, trims the text and leaves empty ones out', () => {
    expect(
      toFilter({
        from: '2026-11-01',
        to: '',
        accountId: 'acc',
        categoryId: 'cat',
        kind: 'transfer',
        text: '  קפה  ',
      }),
    ).toEqual({
      from: '2026-11-01',
      accountId: 'acc',
      categoryId: 'cat',
      kind: 'transfer',
      text: 'קפה',
    });
  });

  it('adds the cursor only for a following page', () => {
    expect(toVariables(EMPTY_FILTERS, 'c1').after).toBe('c1');
    expect('after' in toVariables(EMPTY_FILTERS, null)).toBe(false);
  });
});

describe('fromSearch', () => {
  it('reads the month and the type from the address, and ignores anything else', () => {
    expect(fromSearch({ month: '2026-02', kind: 'transfer' })).toEqual({
      ...EMPTY_FILTERS,
      from: '2026-02-01',
      to: '2026-02-28',
      kind: 'transfer',
    });
    expect(fromSearch({ month: 'x', kind: 'x', text: 'x' })).toEqual(
      EMPTY_FILTERS,
    );
    expect(fromSearch({ month: ['2026-02'] })).toEqual(EMPTY_FILTERS);
    expect(fromSearch({ year: '2026' })).toEqual({
      ...EMPTY_FILTERS,
      from: '2026-01-01',
      to: '2026-12-31',
    });
    expect(fromSearch({ year: '26' })).toEqual(EMPTY_FILTERS);
  });
});

describe('hasFilters / invalidRange', () => {
  it('knows when any filter is active', () => {
    expect(hasFilters(EMPTY_FILTERS)).toBe(false);
    expect(hasFilters({ ...EMPTY_FILTERS, accountId: 'a' })).toBe(true);
  });
  it('flags a range that ends before it starts', () => {
    expect(
      invalidRange({ ...EMPTY_FILTERS, from: '2026-02-01', to: '2026-01-01' }),
    ).toBe(true);
    expect(
      invalidRange({ ...EMPTY_FILTERS, from: '2026-01-01', to: '2026-01-01' }),
    ).toBe(false);
    expect(invalidRange({ ...EMPTY_FILTERS, from: '2026-01-01' })).toBe(false);
  });
});
