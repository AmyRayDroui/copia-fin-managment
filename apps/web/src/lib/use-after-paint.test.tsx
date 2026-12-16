import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAfterPaint } from './use-after-paint';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('is false on first paint and true two frames later', () => {
  const { result } = renderHook(() => useAfterPaint());
  expect(result.current).toBe(false);
  act(() => void vi.advanceTimersByTime(20));
  expect(result.current).toBe(false);
  act(() => void vi.advanceTimersByTime(20));
  expect(result.current).toBe(true);
});

it('cancels cleanly on unmount', () => {
  const { unmount } = renderHook(() => useAfterPaint());
  expect(() => {
    unmount();
    vi.advanceTimersByTime(100);
  }).not.toThrow();
});
