import { describe, expect, it } from 'vitest';
import { clampIndex, stepIndex } from './carousel';

describe('clampIndex', () => {
  it('stays inside the list', () => {
    expect(clampIndex(-1, 12)).toBe(0);
    expect(clampIndex(5, 12)).toBe(5);
    expect(clampIndex(99, 12)).toBe(11);
  });
});

describe('stepIndex', () => {
  it('moves one month with the accessibility increment / decrement actions', () => {
    expect(stepIndex(5, 'increment', 12)).toBe(6);
    expect(stepIndex(5, 'decrement', 12)).toBe(4);
  });
  it('stops at both ends', () => {
    expect(stepIndex(0, 'decrement', 12)).toBe(0);
    expect(stepIndex(11, 'increment', 12)).toBe(11);
  });
});
