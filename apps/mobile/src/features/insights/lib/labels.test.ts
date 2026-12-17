import { describe, expect, it } from 'vitest';
import { categoryLabel } from './labels';

const messages: Record<string, string> = {
  'ledger.categories.groceries': 'Groceries',
  'ledger.categories.uncategorized': 'Uncategorized',
};
const t = Object.assign((k: string) => messages[k] ?? k, {
  has: (k: string) => k in messages,
});

describe('categoryLabel', () => {
  it('prefers a user-created literal name', () => {
    expect(categoryLabel({ name: 'Vets', systemKey: null }, t)).toBe('Vets');
  });
  it('translates system categories', () => {
    expect(categoryLabel({ name: null, systemKey: 'groceries' }, t)).toBe(
      'Groceries',
    );
  });
  it('falls back to Uncategorized (missing category, unknown key)', () => {
    expect(categoryLabel(undefined, t)).toBe('Uncategorized');
    expect(categoryLabel({ name: null, systemKey: 'martian' }, t)).toBe(
      'Uncategorized',
    );
    expect(categoryLabel({ name: null, systemKey: null }, t)).toBe(
      'Uncategorized',
    );
  });
});
