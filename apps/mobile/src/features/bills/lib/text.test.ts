import { describe, expect, it } from 'vitest';
import { billText } from './text';

const t = (key: string, values?: Record<string, string | number>) =>
  `${key}${values ? JSON.stringify(Object.values(values)) : ''}`;
const text = billText(t, 'en', '2026-05-10');

describe('billText', () => {
  it('says "about" for amounts that change', () => {
    const bill = { expectedAmount: 99.9, isEstimate: false };
    expect(text.amount(bill)).toBe('₪99.90');
    expect(text.amount({ ...bill, isEstimate: true })).toBe(
      'bills.about["₪99.90"]',
    );
  });

  it('says when it is due, until it is settled', () => {
    const o = { dueDate: '2026-05-13', status: 'due' };
    expect(text.due(o)).toBe('13 May 2026 · bills.when.in[3]');
    expect(text.due({ ...o, status: 'paid' })).toBe('13 May 2026');
  });

  it('names the interval and the day', () => {
    expect(text.every(3)).toBe('bills.every.m3[3]');
    expect(text.day('2026-05-13')).toBe('13 May 2026');
  });
});
