import { describe, expect, it } from 'vitest';
import { clampIndex, keyStep, nearestIndex } from './carousel';

describe('clampIndex', () => {
  it('stays inside the list', () => {
    expect(clampIndex(-1, 12)).toBe(0);
    expect(clampIndex(5, 12)).toBe(5);
    expect(clampIndex(99, 12)).toBe(11);
  });
});

describe('nearestIndex', () => {
  const centers = [50, 160, 270, 380];
  it('picks the card closest to the centre line', () => {
    expect(nearestIndex(centers, 0)).toBe(0);
    expect(nearestIndex(centers, 200)).toBe(1);
    expect(nearestIndex(centers, 230)).toBe(2);
    expect(nearestIndex(centers, 9999)).toBe(3);
  });
  it('defaults to the first with no items', () => {
    expect(nearestIndex([], 10)).toBe(0);
  });
});

describe('keyStep', () => {
  it('maps arrows to month steps and mirrors them in RTL', () => {
    expect(keyStep('ArrowRight', false)).toBe(1);
    expect(keyStep('ArrowLeft', false)).toBe(-1);
    expect(keyStep('ArrowRight', true)).toBe(-1);
    expect(keyStep('ArrowLeft', true)).toBe(1);
  });
  it('ignores other keys (and never returns -0)', () => {
    expect(keyStep('Enter', false)).toBe(0);
    expect(Object.is(keyStep('Enter', true), 0)).toBe(true);
  });
});
