import { useEffect, useRef } from 'react';

/**
 * Calls `onNear` whenever the returned element scrolls into view (an infinite-scroll sentinel).
 * Environments without IntersectionObserver rely on the explicit "load more" button instead.
 */
export function useNearEnd<T extends Element>(
  onNear: () => void,
  enabled: boolean,
  /** Changes after each page, so a sentinel that is still in view is observed (and fires) again. */
  resetKey: unknown,
  rootMargin = '300px',
) {
  const ref = useRef<T>(null);
  const latest = useRef(onNear);
  latest.current = onNear;
  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) latest.current();
      },
      { rootMargin },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [enabled, resetKey, rootMargin]);
  return ref;
}
