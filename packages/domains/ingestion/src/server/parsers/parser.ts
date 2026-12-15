import type { RowError } from '../../shared/index.js';
import type { Workbook } from '../workbook.js';

/** A row as read from the file: `date` is `YYYY-MM-DD`, `amount` signed (negative = expense). */
export interface RawTxn {
  row: number;
  date: string;
  amount: number;
  description: string;
}
export interface ParseResult {
  rows: RawTxn[];
  errors: RowError[];
}

/**
 * Parser plugin (SPEC §8). A source = one file implementing this + one fixture + one test,
 * appended to `parsers` in registry.ts. Parsers own their source's quirks and never use the runtime locale.
 */
export interface Parser {
  id: string;
  detect(wb: Workbook): boolean;
  parse(wb: Workbook): ParseResult;
}
