import { describe, expect, it } from 'vitest';
import { addToast, MAX_TOASTS, removeToast, type Toast } from './toast';

const toast = (id: number): Toast => ({
  id,
  kind: 'success',
  message: `m${id}`,
});

describe('toast list', () => {
  it('adds at the end and removes by id', () => {
    const list = addToast(addToast([], toast(1)), toast(2));
    expect(list.map((t) => t.id)).toEqual([1, 2]);
    expect(removeToast(list, 1).map((t) => t.id)).toEqual([2]);
    expect(removeToast(list, 99)).toHaveLength(2);
  });

  it('drops the oldest when too many pile up', () => {
    let list: readonly Toast[] = [];
    for (let i = 1; i <= MAX_TOASTS + 2; i++) list = addToast(list, toast(i));
    expect(list).toHaveLength(MAX_TOASTS);
    expect(list[0]!.id).toBe(3);
  });
});
