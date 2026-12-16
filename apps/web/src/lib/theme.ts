export const SCHEME_KEY = 'hl-scheme';
export const schemes = ['light', 'dark', 'system'] as const;
export type SchemePref = (typeof schemes)[number];
export type Scheme = 'light' | 'dark';

export function parseScheme(raw: string | null | undefined): SchemePref {
  return schemes.find((s) => s === raw) ?? 'system';
}

/** `system` follows the OS (live: callers re-resolve on the media query's change event). */
export function resolveScheme(pref: SchemePref, prefersDark: boolean): Scheme {
  if (pref === 'system') return prefersDark ? 'dark' : 'light';
  return pref;
}

/**
 * Runs in <head> before first paint so the page never flashes the wrong theme. Same rules as
 * parseScheme/resolveScheme (a test evaluates this string against them).
 */
export const themeInitScript = `(function(){try{var p=localStorage.getItem(${JSON.stringify(SCHEME_KEY)});var d=matchMedia('(prefers-color-scheme:dark)').matches;document.documentElement.dataset.scheme=p==='light'||p==='dark'?p:d?'dark':'light'}catch(e){}})()`;
