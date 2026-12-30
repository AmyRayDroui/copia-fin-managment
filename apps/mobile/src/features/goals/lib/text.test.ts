import { describe, expect, it } from 'vitest';
import { goalText } from './text';

const t = (key: string, values?: Record<string, string | number>) =>
  `${key}${values ? JSON.stringify(Object.values(values)) : ''}`;
const goal = {
  saved: 400,
  target: 1000,
  targetDate: '2027-02-01',
  neededPerMonth: 200,
};

describe('goalText', () => {
  it('says by when and how much a month, as far as that is known', () => {
    expect(goalText(t, 'en', goal)).toBe(
      'goals.by["1 Feb 2027"] · goals.needed["₪200"]',
    );
    expect(
      goalText(t, 'en', { ...goal, targetDate: null, neededPerMonth: null }),
    ).toBe('');
  });

  it('says when it is reached, or not known', () => {
    expect(goalText(t, 'en', { ...goal, saved: 1000 })).toBe('goals.met');
    expect(goalText(t, 'en', { ...goal, saved: null })).toBe('goals.unknown');
  });
});
