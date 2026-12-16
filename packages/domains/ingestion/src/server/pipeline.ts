import { createHash } from 'node:crypto';
import { round2 } from '@hl/money';
import { ROW_ERROR, type RowError } from '../shared/index.js';
import type { RawTxn } from './parsers/parser.js';

export interface NormalizedTxn {
  row: number;
  date: string;
  amount: number;
  /** Cleaned for display. */
  description: string;
  /** Lower-cased description used in the dedupe key. */
  key: string;
}

/** Bidi marks out, NFC, whitespace collapsed. */
export const cleanText = (s: string) =>
  s
    .replace(/[‎‏‪-‮]/g, '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();

/** Cleans parser output; rows that end up unusable become row errors (the job still completes). */
export function normalize(raw: readonly RawTxn[]): {
  rows: NormalizedTxn[];
  errors: RowError[];
} {
  const rows: NormalizedTxn[] = [];
  const errors: RowError[] = [];
  for (const r of raw) {
    const description = cleanText(r.description);
    const amount = round2(r.amount);
    if (description === '')
      errors.push({ row: r.row, code: ROW_ERROR.MISSING_DESCRIPTION });
    else if (!Number.isFinite(amount) || Math.abs(amount) >= 1e12)
      errors.push({ row: r.row, code: ROW_ERROR.INVALID_AMOUNT });
    else
      rows.push({
        row: r.row,
        date: r.date,
        amount,
        description,
        key: description.toLowerCase(),
      });
  }
  return { rows, errors };
}

/**
 * SPEC §6: sha1(accountId | date | amount.toFixed(2) | normalizedDescription | occurrenceIndex), where
 * occurrenceIndex is the n-th identical (date, amount, description) within the file: two identical
 * same-day purchases get different keys, while re-importing the same file reproduces the same keys.
 */
export function dedupeKeys(
  accountId: string,
  rows: readonly NormalizedTxn[],
): string[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const base = `${accountId}|${r.date}|${r.amount.toFixed(2)}|${r.key}`;
    const index = seen.get(base) ?? 0;
    seen.set(base, index + 1);
    return createHash('sha1').update(`${base}|${index}`).digest('hex');
  });
}
