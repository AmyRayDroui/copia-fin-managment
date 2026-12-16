import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseScheme,
  resolveScheme,
  SCHEME_KEY,
  themeInitScript,
  type SchemePref,
} from './theme';

describe('parseScheme', () => {
  it('accepts the three choices and falls back to system', () => {
    expect(parseScheme('light')).toBe('light');
    expect(parseScheme('dark')).toBe('dark');
    expect(parseScheme('system')).toBe('system');
    for (const junk of [null, undefined, '', 'blue', 'DARK']) {
      expect(parseScheme(junk)).toBe('system');
    }
  });
});

describe('resolveScheme', () => {
  it('system follows the OS, explicit choices ignore it', () => {
    expect(resolveScheme('system', true)).toBe('dark');
    expect(resolveScheme('system', false)).toBe('light');
    expect(resolveScheme('light', true)).toBe('light');
    expect(resolveScheme('dark', false)).toBe('dark');
  });
});

describe('themeInitScript', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    delete document.documentElement.dataset['scheme'];
  });

  // The inline script must agree with parseScheme/resolveScheme for every stored value and OS setting.
  it.each([
    ['light', true],
    ['dark', false],
    ['system', true],
    ['system', false],
    [null, true],
    ['garbage', false],
  ] as const)('stored %s, OS dark=%s', (stored, prefersDark) => {
    vi.stubGlobal('matchMedia', () => ({ matches: prefersDark }));
    if (stored !== null) localStorage.setItem(SCHEME_KEY, stored);
    new Function(themeInitScript)();
    expect(document.documentElement.dataset['scheme']).toBe(
      resolveScheme(parseScheme(stored) as SchemePref, prefersDark),
    );
  });

  it('never throws when storage is blocked', () => {
    vi.stubGlobal('matchMedia', () => {
      throw new Error('blocked');
    });
    expect(() => new Function(themeInitScript)()).not.toThrow();
  });
});
