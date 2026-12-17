import { describe, expect, it } from 'vitest';
import { budgetStatus } from './status';

describe('budgetStatus', () => {
  it('reports what is left, with bar progress', () => {
    expect(budgetStatus(1000, 250)).toEqual({
      kind: 'left',
      amount: 750,
      planned: 1000,
      progress: 0.25,
    });
  });
  it('exactly on budget is "left 0", full bar', () => {
    expect(budgetStatus(500, 500)).toMatchObject({
      kind: 'left',
      amount: 0,
      progress: 1,
    });
  });
  it('reports the overshoot and caps the bar', () => {
    expect(budgetStatus(1000, 1480)).toMatchObject({
      kind: 'over',
      amount: 480,
      progress: 1,
    });
  });
  it('has no status without a usable budget; refunds give an empty bar', () => {
    expect(budgetStatus(null, 10)).toEqual({ kind: 'none' });
    expect(budgetStatus(0, 10)).toEqual({ kind: 'none' });
    expect(budgetStatus(100, -30)).toMatchObject({ kind: 'left', progress: 0 });
  });
});
