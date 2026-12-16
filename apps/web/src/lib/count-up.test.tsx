import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REDUCED, stubMatchMedia } from '../testing/matchmedia';
import {
  easeOutExpo,
  interpolate,
  useCountUp,
  usePrefersReducedMotion,
} from './count-up';

describe('easing', () => {
  it('runs 0 -> 1 monotonically and clamps outside', () => {
    expect(easeOutExpo(-1)).toBe(0);
    expect(easeOutExpo(0)).toBe(0);
    expect(easeOutExpo(1)).toBe(1);
    expect(easeOutExpo(2)).toBe(1);
    expect(easeOutExpo(0.5)).toBeGreaterThan(0.9);
    expect(easeOutExpo(0.2)).toBeLessThan(easeOutExpo(0.4));
  });
  it('interpolates between values, either direction', () => {
    expect(interpolate(100, 200, 0)).toBe(100);
    expect(interpolate(100, 200, 1)).toBe(200);
    expect(interpolate(200, 100, 1)).toBe(100);
  });
});

describe('hooks', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('counts up to the target and re-targets from where it is', () => {
    stubMatchMedia();
    const { result, rerender } = renderHook(({ v }) => useCountUp(v, 100), {
      initialProps: { v: 1000 },
    });
    expect(result.current).toBe(0);
    act(() => void vi.advanceTimersByTime(60));
    expect(result.current).toBeGreaterThan(0);
    expect(result.current).toBeLessThan(1000);
    act(() => void vi.advanceTimersByTime(200));
    expect(result.current).toBe(1000);
    rerender({ v: 400 });
    act(() => void vi.advanceTimersByTime(20));
    expect(result.current).toBeLessThan(1000);
    act(() => void vi.advanceTimersByTime(200));
    expect(result.current).toBe(400);
  });

  it('jumps straight to the target under prefers-reduced-motion, and reacts live', () => {
    const mq = stubMatchMedia({ [REDUCED]: true });
    const { result } = renderHook(() => useCountUp(500));
    expect(result.current).toBe(500);
    const reduced = renderHook(() => usePrefersReducedMotion());
    expect(reduced.result.current).toBe(true);
    act(() => mq.set(REDUCED, false));
    expect(reduced.result.current).toBe(false);
  });
});
