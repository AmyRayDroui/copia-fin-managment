export const SCHEME_KEY = 'hl-scheme';
export const schemes = ['light', 'dark', 'system'] as const;
export type SchemePref = (typeof schemes)[number];
export type Scheme = 'light' | 'dark';

export function parseScheme(raw: string | null | undefined): SchemePref {
  return schemes.find((s) => s === raw) ?? 'system';
}

/** `system` follows the OS (live: the caller re-resolves when `useColorScheme` changes). */
export function resolveScheme(
  pref: SchemePref,
  system: string | null | undefined,
): Scheme {
  if (pref === 'system') return system === 'dark' ? 'dark' : 'light';
  return pref;
}
