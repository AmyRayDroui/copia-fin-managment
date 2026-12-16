import { describe, expect, it } from 'vitest';
import { checkState, prune, toggle, toggleAll } from './selection';

describe('selection', () => {
  it('toggles one id on and off without mutating', () => {
    const empty = new Set<string>();
    const one = toggle(empty, 'a');
    expect([...one]).toEqual(['a']);
    expect(empty.size).toBe(0);
    expect(toggle(one, 'a').size).toBe(0);
  });

  it('select-all selects every loaded row, or clears when all are selected', () => {
    const ids = ['a', 'b', 'c'];
    expect([...toggleAll(new Set(['a']), ids)]).toEqual(ids);
    expect(toggleAll(new Set(ids), ids).size).toBe(0);
    expect(toggleAll(new Set(), []).size).toBe(0);
  });

  it('prunes ids that are no longer listed, keeping the same set when nothing changes', () => {
    const sel = new Set(['a', 'b']);
    expect(prune(sel, ['a', 'b', 'c'])).toBe(sel);
    expect([...prune(sel, ['b'])]).toEqual(['b']);
  });

  it('reports checked / partial for the header checkbox', () => {
    const ids = ['a', 'b'];
    expect(checkState(new Set(), ids)).toEqual({
      checked: false,
      partial: false,
    });
    expect(checkState(new Set(['a']), ids)).toEqual({
      checked: false,
      partial: true,
    });
    expect(checkState(new Set(ids), ids)).toEqual({
      checked: true,
      partial: false,
    });
    expect(checkState(new Set(), [])).toEqual({
      checked: false,
      partial: false,
    });
  });
});
