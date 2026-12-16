import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

/** Exponential ease-out, 0..1 -> 0..1 (the curve the design uses for numbers and bars). */
export const easeOutExpo = (k: number): number =>
  k >= 1 ? 1 : k <= 0 ? 0 : 1 - Math.pow(2, -10 * k);

/** The value `k` (0..1 of the animation) of the way from `from` to `to`. */
export const interpolate = (from: number, to: number, k: number): number =>
  from + (to - from) * easeOutExpo(k);

const QUERY = '(prefers-reduced-motion: reduce)';

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const mq = window.matchMedia(QUERY);
      mq.addEventListener('change', notify);
      return () => mq.removeEventListener('change', notify);
    },
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}

/**
 * Counts from the previous value (initially 0) up to `target`. Under reduced motion the target is
 * returned straight away. Starts at 0 on the server and first paint, so there is no mismatch.
 */
export function useCountUp(target: number, durationMs = 900): number {
  const reduced = usePrefersReducedMotion();
  const [shown, setShown] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    if (reduced) {
      last.current = target;
      setShown(target);
      return;
    }
    const from = last.current;
    const t0 = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const k = Math.min(1, (now - t0) / durationMs);
      last.current = interpolate(from, target, k);
      setShown(last.current);
      if (k < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [target, reduced, durationMs]);
  return shown;
}
