import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RTL guard (SPEC §11): the UI must use logical properties only. Fails on physical Tailwind
 * utilities (ml-, pr-, left-, text-left, rounded-l, border-r, ...) in class strings and on
 * physical CSS declarations (margin-left, right:, text-align: left, ...).
 */
export const PHYSICAL_TAILWIND =
  /(?<![\w-])-?(?:(?:m[lr]|p[lr]|scroll-m[lr]|scroll-p[lr]|left|right)(?=-\w)|(?:rounded-(?:l|r|tl|tr|bl|br)|border-[lr]|float-(?:left|right)|clear-(?:left|right)|text-(?:left|right))(?=-|[\s"'`\]:]|$))/;
export const PHYSICAL_CSS =
  /(?:^|[\s;{])(?:margin-(?:left|right)|padding-(?:left|right)|border-(?:left|right)(?:-[a-z]+)?|border-(?:top|bottom)-(?:left|right)-radius|(?:left|right)\s*:|(?:float|clear)\s*:\s*(?:left|right)|text-align\s*:\s*(?:left|right))/;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return ['.ts', '.tsx', '.css'].includes(extname(e.name)) &&
      !e.name.includes('.test.')
      ? [path]
      : [];
  });
}

describe('logical properties only', () => {
  const files = sources(join(import.meta.dirname));

  it('finds the sources it is meant to guard', () => {
    expect(files.some((f) => f.endsWith('globals.css'))).toBe(true);
    expect(files.some((f) => f.endsWith('dashboard.tsx'))).toBe(true);
  });

  it.each(files.map((f) => [f.slice(import.meta.dirname.length + 1), f]))(
    '%s',
    (_name, file) => {
      const text = readFileSync(file!, 'utf8');
      const css = file!.endsWith('.css');
      const bad = text
        .split('\n')
        .map((line, i) => ({ line, n: i + 1 }))
        .filter(({ line }) =>
          css ? PHYSICAL_CSS.test(line) : PHYSICAL_TAILWIND.test(line),
        );
      expect(bad.map((b) => `${b.n}: ${b.line.trim()}`)).toEqual([]);
    },
  );

  it('the patterns do catch physical utilities (and spare logical ones)', () => {
    for (const bad of [
      'className="ml-2"',
      'class="pr-4 text-left"',
      '"-left-2"',
      'rounded-tl-lg',
      'border-r',
      'float-right',
    ]) {
      expect(PHYSICAL_TAILWIND.test(bad), bad).toBe(true);
    }
    for (const ok of [
      'ms-2 pe-4 text-start',
      'start-0 end-0 rounded-s-lg border-e',
      'sm:grid-cols-2 gap-5 px-5 mx-auto',
      'bg-left-top-no', // not a utility we ban
      'flex-1 overflow-x-auto',
    ]) {
      expect(PHYSICAL_TAILWIND.test(ok), ok).toBe(false);
    }
    for (const bad of [
      'margin-left: 4px;',
      '  right: 0;',
      'text-align: left;',
      'border-top-left-radius: 4px',
      'float: right',
    ]) {
      expect(PHYSICAL_CSS.test(bad), bad).toBe(true);
    }
    for (const ok of [
      'margin-inline-start: 4px;',
      'inset-inline-start: 0;',
      'text-align: center;',
      'padding: 3px;',
      'border-radius: 5px;',
    ]) {
      expect(PHYSICAL_CSS.test(ok), ok).toBe(false);
    }
  });
});
