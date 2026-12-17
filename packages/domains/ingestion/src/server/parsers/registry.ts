import type { Workbook } from '../workbook.js';
import { genericParser } from './generic.js';
import { maxParser } from './max.js';
import { otsarParser } from './otsar.js';
import type { Parser } from './parser.js';

/** Source-specific parsers go before the generic one: the first whose `detect` matches wins. */
export const parsers: readonly Parser[] = [
  maxParser,
  otsarParser,
  genericParser,
];

export class ParserRegistry {
  constructor(private readonly all: readonly Parser[] = parsers) {}

  ids(): string[] {
    return this.all.map((p) => p.id);
  }

  has(id: string): boolean {
    return this.all.some((p) => p.id === id);
  }

  /** The explicit `source` when given, else the first parser that detects the workbook. */
  select(wb: Workbook, source?: string | null): Parser {
    const found = source
      ? this.all.find((p) => p.id === source)
      : this.all.find((p) => p.detect(wb));
    if (!found)
      throw new Error(
        source ? `Unknown source: ${source}` : 'No parser recognizes this file',
      );
    return found;
  }
}
