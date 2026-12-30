import { describe, expect, it } from 'vitest';
import { press, shiftDay, toInput, type Entry, type Key } from './entry';

const type = (keys: string) =>
  [...keys].reduce(
    (text, k) => press(text, (k === '<' ? 'erase' : k) as Key),
    '',
  );

describe('keypad', () => {
  it.each([
    ['1250', '1250'],
    ['12.5', '12.5'],
    ['12.505', '12.50'], // no third decimal
    ['1..5', '1.5'],
    ['.5', '0.5'],
    ['007', '7'],
    ['12<<3', '3'],
    ['<', ''],
    ['12345678901', '123456789'],
  ])('%s gives %s', (keys, text) => expect(type(keys)).toBe(text));
});

describe('toInput', () => {
  const entry: Entry = {
    amount: '12.5',
    direction: 'out',
    accountId: 'a',
    date: '2026-12-16',
    description: ' ',
    categoryId: 'c',
  };
  it('signs the amount and falls back to the category as the description', () => {
    expect(toInput(entry, 'Health')).toEqual({
      accountId: 'a',
      date: '2026-12-16',
      amount: -12.5,
      description: 'Health',
      categoryId: 'c',
    });
    expect(
      toInput({ ...entry, direction: 'in', description: ' Tip ' }, 'x'),
    ).toMatchObject({ amount: 12.5, description: 'Tip' });
  });
  it('needs an amount and an account', () => {
    expect(toInput({ ...entry, amount: '0.' }, 'x')).toBeUndefined();
    expect(toInput({ ...entry, accountId: '' }, 'x')).toBeUndefined();
  });
});

describe('shiftDay', () => {
  it('crosses months and leap days', () => {
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDay('2028-03-01', -1)).toBe('2028-02-29');
  });
});
