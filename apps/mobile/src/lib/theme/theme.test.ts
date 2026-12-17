import { describe, expect, it } from 'vitest';
import { parseScheme, resolveScheme } from './scheme';
import { colors, fontFamily } from './tokens';

describe('scheme', () => {
  it('parses a stored preference, system by default', () => {
    expect(parseScheme('light')).toBe('light');
    expect(parseScheme('dark')).toBe('dark');
    expect(parseScheme('system')).toBe('system');
    expect(parseScheme('purple')).toBe('system');
    expect(parseScheme(null)).toBe('system');
    expect(parseScheme(undefined)).toBe('system');
  });

  it('system follows the OS; an explicit choice wins', () => {
    expect(resolveScheme('system', 'dark')).toBe('dark');
    expect(resolveScheme('system', 'light')).toBe('light');
    expect(resolveScheme('system', null)).toBe('light');
    expect(resolveScheme('light', 'dark')).toBe('light');
    expect(resolveScheme('dark', 'light')).toBe('dark');
  });
});

/** WCAG relative luminance contrast of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe('tokens', () => {
  it('has a six-colour chart palette in both schemes', () => {
    expect(colors.light.c).toHaveLength(6);
    expect(colors.dark.c).toHaveLength(6);
  });

  it.each(['light', 'dark'] as const)(
    'text is readable on its surfaces in %s (WCAG AA, 4.5:1)',
    (scheme) => {
      const c = colors[scheme];
      for (const [fg, bg] of [
        [c.ink, c.bg],
        [c.ink, c.card],
        [c.muted, c.card],
        [c.muted, c.bg],
        [c.muted, c.soft],
        [c.onAccent, c.accent],
        [c.exp, c.card],
        [c.ink, c.tintNet],
      ] as const)
        expect(contrast(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      // The KPI amounts are 18pt extra-bold: large text, which needs 3:1.
      for (const [fg, bg] of [
        [c.inc, c.tintInc],
        [c.exp, c.tintExp],
      ] as const)
        expect(contrast(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(3);
    },
  );

  it('uses Nunito for English and Heebo (Hebrew + Latin) for Hebrew', () => {
    expect(fontFamily('en')).toBe('Nunito_400Regular');
    expect(fontFamily('en', 'extrabold')).toBe('Nunito_800ExtraBold');
    expect(fontFamily('he', 'bold')).toBe('Heebo_700Bold');
  });
});
