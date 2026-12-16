import { vi } from 'vitest';

type Listener = () => void;

/** A controllable `window.matchMedia` stand-in; `set(query, matches)` fires change listeners. */
export function stubMatchMedia(initial: Record<string, boolean> = {}) {
  const state = { ...initial };
  const listeners = new Map<string, Set<Listener>>();
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return state[query] ?? false;
    },
    media: query,
    addEventListener: (_: string, fn: Listener) => {
      (listeners.get(query) ?? listeners.set(query, new Set()).get(query)!).add(
        fn,
      );
    },
    removeEventListener: (_: string, fn: Listener) =>
      listeners.get(query)?.delete(fn),
  }));
  return {
    set(query: string, matches: boolean) {
      state[query] = matches;
      listeners.get(query)?.forEach((fn) => fn());
    },
  };
}

export const REDUCED = '(prefers-reduced-motion: reduce)';
export const DARK = '(prefers-color-scheme: dark)';
