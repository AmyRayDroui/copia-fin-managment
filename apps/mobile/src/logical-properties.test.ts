import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RTL guard (SPEC §11), the React Native counterpart of the web app's logical-properties test.
 * Styles must be logical so Hebrew (RTL) mirrors by itself: marginStart/End, paddingStart/End,
 * borderStartWidth, start/end, `flexDirection: 'row'` (which React Native flips), no `textAlign`
 * of left/right. Fails on the physical ones.
 *
 * Escape hatch, for the rare case that is truly physical (e.g. a bitmap that must not mirror): end
 * the line with `// rtl-ok: <why>`.
 */
export const PHYSICAL =
  /(?:\b(?:left|right)\s*:|\b(?:margin|padding)(?:Left|Right)\b|\bborder(?:Left|Right)(?:Width|Color)?\b|\bborder(?:Top|Bottom)(?:Left|Right)Radius\b|\btextAlign\s*:\s*['"`](?:left|right)['"`]|\bwritingDirection\s*:\s*['"`](?:ltr|rtl)['"`])/;
export const ALLOWED = /\/\/\s*rtl-ok:\s*\S/;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return ['.ts', '.tsx'].includes(extname(e.name)) &&
      !e.name.includes('.test.')
      ? [path]
      : [];
  });
}

const APP = resolve(__dirname, '..');
const files = [...sources(join(APP, 'app')), ...sources(join(APP, 'src'))];
const rel = (f: string) => f.slice(APP.length + 1);

describe('logical properties only', () => {
  it('finds the sources it is meant to guard', () => {
    expect(files.some((f) => f.endsWith('dashboard.tsx'))).toBe(true);
    expect(files.some((f) => f.endsWith('_layout.tsx'))).toBe(true);
  });

  it.each(files.map((f) => [rel(f), f]))('%s', (_name, file) => {
    const bad = readFileSync(file!, 'utf8')
      .split('\n')
      .map((line, i) => ({ line, n: i + 1 }))
      .filter(({ line }) => PHYSICAL.test(line) && !ALLOWED.test(line));
    expect(bad.map((b) => `${b.n}: ${b.line.trim()}`)).toEqual([]);
  });

  it('the pattern catches physical styles (and spares logical ones)', () => {
    for (const bad of [
      'left: 0,',
      '  right: 8,',
      'marginLeft: 4',
      'paddingRight: 4,',
      'borderLeftWidth: 1',
      'borderRightColor: red',
      'borderTopLeftRadius: 8',
      "textAlign: 'left'",
      'textAlign: "right"',
      "writingDirection: 'rtl'",
    ]) {
      expect(PHYSICAL.test(bad), bad).toBe(true);
    }
    for (const ok of [
      'marginStart: 4,',
      'paddingEnd: 4',
      'start: 0, end: 0,',
      'borderStartWidth: 1',
      'borderTopStartRadius: 8',
      "textAlign: 'center'",
      "kind: 'left'",
      "flexDirection: 'row'",
      'marginHorizontal: 12',
    ]) {
      expect(PHYSICAL.test(ok), ok).toBe(false);
    }
  });

  it('the escape hatch needs a reason', () => {
    expect(
      ALLOWED.test('left: 0, // rtl-ok: a bitmap that must not mirror'),
    ).toBe(true);
    expect(ALLOWED.test('left: 0, // rtl-ok')).toBe(false);
    expect(ALLOWED.test('left: 0,')).toBe(false);
  });
});
