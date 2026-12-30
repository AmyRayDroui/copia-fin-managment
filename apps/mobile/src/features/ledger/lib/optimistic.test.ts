import { describe, expect, it, vi } from 'vitest';
import {
  applyCategory,
  optimisticBulk,
  optimisticCategorize,
} from './optimistic';

const tx = {
  id: 't1',
  accountId: 'a1',
  date: '2026-12-01',
  description: 'Rami Levy',
  merchant: null,
  note: null,
  amount: -120.5,
  currency: 'ILS',
  categoryId: null,
  importJobId: null,
  origin: 'import',
  kind: 'regular',
  counterpartAccountId: null,
  transferPairId: null,
};

describe('optimistic responses', () => {
  it('a re-categorised transaction is the same row with the new category', () => {
    expect(optimisticCategorize(tx, 'groceries').updateTransaction).toEqual({
      ...tx,
      categoryId: 'groceries',
    });
    expect(
      optimisticCategorize(tx, null).updateTransaction.categoryId,
    ).toBeNull();
  });
  it('a bulk edit reports how many rows it touches', () => {
    expect(optimisticBulk(['a', 'b', 'c'])).toEqual({ bulkCategorize: 3 });
  });
});

describe('applyCategory', () => {
  it('writes the category onto every cached transaction and skips unknown ones', () => {
    const modify = vi.fn(() => true);
    const cache = {
      identify: ({ id }: { id: string }) =>
        id === 'ghost' ? undefined : `Transaction:${id}`,
      modify,
    };
    applyCategory(cache, ['t1', 'ghost', 't2'], 'dining');
    expect(modify).toHaveBeenCalledTimes(2);
    const calls = modify.mock.calls as unknown as [
      { id: string; fields: { categoryId: () => unknown } },
    ][];
    expect(calls.map(([c]) => c.id)).toEqual([
      'Transaction:t1',
      'Transaction:t2',
    ]);
    expect(calls[0]![0].fields.categoryId()).toBe('dining');
  });
});
