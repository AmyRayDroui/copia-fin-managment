import { describe, expect, it } from 'vitest';
import { EMPTY_FILTERS, PAGE_SIZE, toVariables, visibleRows } from './filters';

describe('toVariables', () => {
  it('asks for every month with no filter', () => {
    expect(toVariables(EMPTY_FILTERS)).toEqual({
      filter: undefined,
      first: PAGE_SIZE,
    });
  });
  it('turns a month into its inclusive date range', () => {
    expect(
      toVariables({ month: '2026-02', uncategorizedOnly: false }).filter,
    ).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });
  it('adds the cursor of the next page', () => {
    expect(toVariables(EMPTY_FILTERS, 'c9')).toMatchObject({ after: 'c9' });
    expect(toVariables(EMPTY_FILTERS, null)).not.toHaveProperty('after');
  });
});

describe('visibleRows', () => {
  const rows = [
    { id: 'a', categoryId: 'x' },
    { id: 'b', categoryId: null },
    { id: 'c' },
  ];
  it('shows everything by default', () => {
    expect(visibleRows(rows, EMPTY_FILTERS)).toHaveLength(3);
  });
  it('keeps the uncategorized rows only when asked', () => {
    expect(
      visibleRows(rows, { month: null, uncategorizedOnly: true }).map(
        (r) => r.id,
      ),
    ).toEqual(['b', 'c']);
  });
});
