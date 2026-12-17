import { describe, expect, it } from 'vitest';
import {
  LOCALE_KEY,
  loadPrefs,
  loadRestart,
  saveRestart,
  saveLocale,
  saveScheme,
  type KeyValueStore,
} from './prefs';

function memory(initial: Record<string, string> = {}): KeyValueStore & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem: async (k) => data[k] ?? null,
    setItem: async (k, v) => void (data[k] = v),
  };
}

describe('prefs', () => {
  it('defaults: no stored language, system theme', async () => {
    expect(await loadPrefs(memory())).toEqual({
      locale: undefined,
      scheme: 'system',
    });
  });

  it('round-trips the language and the theme', async () => {
    const store = memory();
    await saveLocale(store, 'he');
    await saveScheme(store, 'dark');
    expect(await loadPrefs(store)).toEqual({ locale: 'he', scheme: 'dark' });
  });

  it('ignores garbage', async () => {
    expect(
      await loadPrefs(memory({ [LOCALE_KEY]: 'fr', 'hl-scheme': 'neon' })),
    ).toEqual({ locale: undefined, scheme: 'system' });
  });

  it('remembers and clears the restart direction', async () => {
    const store = memory();
    expect(await loadRestart(store)).toBeNull();
    await saveRestart(store, 'rtl');
    expect(await loadRestart(store)).toBe('rtl');
    await saveRestart(store, null);
    expect(await loadRestart(store)).toBeNull();
  });
});
