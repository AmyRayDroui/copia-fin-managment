import { describe, expect, it } from 'vitest';
import { directionChange, ensurePluralRules, resolveLocale } from './locale';

describe('resolveLocale', () => {
  it('prefers the stored choice over the device', () => {
    expect(resolveLocale('he', ['en-US'])).toBe('he');
    expect(resolveLocale('en', ['he-IL'])).toBe('en');
  });
  it('ignores an unsupported stored value', () => {
    expect(resolveLocale('fr', ['he-IL'])).toBe('he');
  });
  it('picks the first supported device language, ignoring region and case', () => {
    expect(resolveLocale(null, ['fr-FR', 'HE_il', 'en-US'])).toBe('he');
    expect(resolveLocale(undefined, ['en-GB'])).toBe('en');
  });
  it('falls back to English', () => {
    expect(resolveLocale(null, ['fr-FR'])).toBe('en');
    expect(resolveLocale(null, [])).toBe('en');
    expect(resolveLocale(null, [''])).toBe('en');
  });
});

describe('directionChange', () => {
  it('is null when the layout direction already matches', () => {
    expect(directionChange('en', false)).toBeNull();
    expect(directionChange('he', true)).toBeNull();
  });
  it('names the direction to force (restart needed) when it does not', () => {
    expect(directionChange('he', false)).toBe('rtl');
    expect(directionChange('en', true)).toBe('ltr');
  });
});

describe('ensurePluralRules', () => {
  it('leaves a real Intl.PluralRules alone', () => {
    const intl = { PluralRules: Intl.PluralRules };
    expect(ensurePluralRules(intl)).toBe(false);
    expect(intl.PluralRules).toBe(Intl.PluralRules);
  });

  it('installs a fallback with the CLDR one/other (and Hebrew two) rules', () => {
    const intl: { PluralRules?: unknown } = {};
    expect(ensurePluralRules(intl)).toBe(true);
    const Rules = intl.PluralRules as new (locale?: string | string[]) => {
      select(n: number): string;
      resolvedOptions(): { locale: string };
    };
    const en = new Rules('en-IL');
    expect([0, 1, 2, 5].map((n) => en.select(n))).toEqual([
      'other',
      'one',
      'other',
      'other',
    ]);
    const he = new Rules(['he-IL']);
    expect([0, 1, 2, 3].map((n) => he.select(n))).toEqual([
      'other',
      'one',
      'two',
      'other',
    ]);
    expect(new Rules().select(1)).toBe('one');
    expect(en.resolvedOptions().locale).toBe('en-IL');
    expect(
      (
        intl.PluralRules as { supportedLocalesOf(l: string): string[] }
      ).supportedLocalesOf('he'),
    ).toEqual(['he']);
  });
});
