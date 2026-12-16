import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDebounced } from './use-debounced';
import { useNearEnd } from './use-near-end';

describe('useDebounced', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('follows the value only after it has been still for the delay', () => {
    const { result, rerender } = renderHook(({ v }) => useDebounced(v, 300), {
      initialProps: { v: 'a' },
    });
    rerender({ v: 'ab' });
    rerender({ v: 'abc' });
    act(() => vi.advanceTimersByTime(299));
    expect(result.current).toBe('a');
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe('abc');
  });
});

describe('useNearEnd', () => {
  const observers: {
    cb: IntersectionObserverCallback;
    disconnect: () => void;
  }[] = [];
  beforeEach(() => {
    observers.length = 0;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        disconnect = vi.fn();
        observe = vi.fn();
        constructor(cb: IntersectionObserverCallback) {
          observers.push({ cb, disconnect: this.disconnect });
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const hook = (enabled: boolean, key = 0, onNear = vi.fn()) => {
    const utils = renderHook(
      (p: { enabled: boolean; key: number }) => {
        const ref = useNearEnd<HTMLDivElement>(onNear, p.enabled, p.key);
        // Attach a real element before the effect runs.
        if (!ref.current)
          (ref as { current: HTMLDivElement | null }).current =
            document.createElement('div');
        return ref;
      },
      { initialProps: { enabled, key } },
    );
    return { ...utils, onNear };
  };

  const fire = (isIntersecting: boolean) =>
    act(() =>
      observers
        .at(-1)!
        .cb(
          [{ isIntersecting } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        ),
    );

  it('calls back when the sentinel comes into view, not when it leaves', () => {
    const { onNear } = hook(true);
    fire(false);
    expect(onNear).not.toHaveBeenCalled();
    fire(true);
    expect(onNear).toHaveBeenCalledOnce();
  });

  it('does not observe when disabled, and re-observes when the key changes', () => {
    const off = hook(false);
    expect(observers).toHaveLength(0);
    off.unmount();
    const on = hook(true, 1);
    expect(observers).toHaveLength(1);
    on.rerender({ enabled: true, key: 2 });
    expect(observers).toHaveLength(2);
    expect(observers[0]!.disconnect).toHaveBeenCalled();
  });

  it('is a no-op without IntersectionObserver', () => {
    vi.unstubAllGlobals();
    expect(() => hook(true)).not.toThrow();
  });
});
