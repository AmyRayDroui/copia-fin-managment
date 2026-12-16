import { useCallback, useEffect, useState } from 'react';
import {
  parseScheme,
  resolveScheme,
  SCHEME_KEY,
  type SchemePref,
} from './theme';

const DARK = '(prefers-color-scheme: dark)';

/**
 * The saved theme choice, applied to <html data-scheme>. `system` re-resolves live when the OS
 * switches. The init script in <head> already set the attribute before first paint; this keeps it
 * in step afterwards.
 */
export function useScheme(): [SchemePref, (next: SchemePref) => void] {
  const [pref, setPref] = useState<SchemePref>('system');

  useEffect(() => {
    try {
      setPref(parseScheme(localStorage.getItem(SCHEME_KEY)));
    } catch {
      /* storage blocked: stay on system */
    }
  }, []);

  useEffect(() => {
    const mq = window.matchMedia(DARK);
    const apply = () => {
      document.documentElement.dataset['scheme'] = resolveScheme(
        pref,
        mq.matches,
      );
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [pref]);

  const choose = useCallback((next: SchemePref) => {
    setPref(next);
    try {
      localStorage.setItem(SCHEME_KEY, next);
    } catch {
      /* the choice just won't be remembered */
    }
  }, []);

  return [pref, choose];
}
