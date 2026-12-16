import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DARK, stubMatchMedia } from '../testing/matchmedia';
import { SCHEME_KEY } from './theme';
import { useScheme } from './use-scheme';

const attr = () => document.documentElement.dataset['scheme'];

describe('useScheme', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    delete document.documentElement.dataset['scheme'];
  });

  it('defaults to system and follows the OS live', () => {
    const mq = stubMatchMedia({ [DARK]: false });
    const { result } = renderHook(() => useScheme());
    expect(result.current[0]).toBe('system');
    expect(attr()).toBe('light');
    act(() => mq.set(DARK, true));
    expect(attr()).toBe('dark');
    act(() => mq.set(DARK, false));
    expect(attr()).toBe('light');
  });

  it('remembers an explicit choice and stops following the OS', () => {
    const mq = stubMatchMedia({ [DARK]: false });
    const { result } = renderHook(() => useScheme());
    act(() => result.current[1]('dark'));
    expect(attr()).toBe('dark');
    expect(localStorage.getItem(SCHEME_KEY)).toBe('dark');
    act(() => mq.set(DARK, false));
    expect(attr()).toBe('dark');
  });

  it('restores the saved choice on mount', () => {
    stubMatchMedia({ [DARK]: false });
    localStorage.setItem(SCHEME_KEY, 'dark');
    const { result } = renderHook(() => useScheme());
    expect(result.current[0]).toBe('dark');
    expect(attr()).toBe('dark');
  });

  it('still works when storage is blocked', () => {
    stubMatchMedia({ [DARK]: true });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const { result } = renderHook(() => useScheme());
    expect(attr()).toBe('dark');
    act(() => result.current[1]('light'));
    expect(attr()).toBe('light');
    vi.restoreAllMocks();
  });
});
