import { sum } from '@hl/money';
import type { RowError } from '../../shared/index.js';
import type { Cell, Sheet, Workbook } from '../workbook.js';
import type { Parser, ParseResult, RawTxn } from './parser.js';
import { parseAmount, parseDate } from './values.js';

type Column = 'date' | 'description' | 'amount' | 'debit' | 'credit';

// Header aliases (lower-case, punctuation-free), English and Hebrew.
const ALIASES: Record<Column, string[]> = {
  date: [
    'date',
    'transaction date',
    'posting date',
    'value date',
    'purchase date',
    'תאריך',
    'תאריך עסקה',
    'תאריך רכישה',
    'תאריך ערך',
    'תאריך פעולה',
  ],
  description: [
    'description',
    'details',
    'memo',
    'payee',
    'merchant',
    'name',
    'תיאור',
    'תיאור הפעולה',
    'פרטים',
    'בית עסק',
    'שם בית עסק',
    'הפעולה',
  ],
  amount: [
    'amount',
    'transaction amount',
    'סכום',
    'סכום עסקה',
    'סכום החיוב',
    'סכום בש"ח',
  ],
  debit: ['debit', 'withdrawal', 'חובה', 'משיכה', 'חיוב'],
  credit: ['credit', 'deposit', 'זכות', 'הפקדה', 'זיכוי'],
};

const headerKey = (cell: Cell) =>
  typeof cell === 'string'
    ? cell
        .replace(/[‎‏‪-‮]/g, '')
        .replace(/[:*()]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
    : '';

function mapHeader(cells: Cell[]): Partial<Record<Column, number>> | null {
  const cols: Partial<Record<Column, number>> = {};
  cells.forEach((cell, i) => {
    const key = headerKey(cell);
    if (!key) return;
    for (const col of Object.keys(ALIASES) as Column[])
      if (cols[col] === undefined && ALIASES[col].includes(key)) cols[col] = i;
  });
  const hasMoney =
    cols.amount !== undefined ||
    cols.debit !== undefined ||
    cols.credit !== undefined;
  return cols.date !== undefined && cols.description !== undefined && hasMoney
    ? cols
    : null;
}

/** The first of the first 30 rows that looks like a header (banks put a title block above it). */
function findHeader(sheet: Sheet) {
  for (let i = 0; i < Math.min(sheet.rows.length, 30); i++) {
    const cols = mapHeader(sheet.rows[i]!);
    if (cols) return { index: i, cols };
  }
  return null;
}

const isBlank = (c: Cell | undefined) =>
  c === null || c === undefined || (typeof c === 'string' && c.trim() === '');

function amountOf(row: Cell[], cols: Partial<Record<Column, number>>) {
  if (cols.amount !== undefined) return parseAmount(row[cols.amount] ?? null);
  const debit = cols.debit !== undefined ? row[cols.debit] : null;
  const credit = cols.credit !== undefined ? row[cols.credit] : null;
  if (isBlank(debit) && isBlank(credit)) return null;
  const d = isBlank(debit) ? 0 : parseAmount(debit ?? null);
  const c = isBlank(credit) ? 0 : parseAmount(credit ?? null);
  return d === null || c === null ? null : sum([Math.abs(c), -Math.abs(d)]);
}

/** Header-matching parser for any bank/card export with date, description and amount (or debit/credit) columns. */
export const genericParser: Parser = {
  id: 'generic',

  detect: (wb: Workbook) => wb.sheets.some((s) => findHeader(s) !== null),

  parse(wb: Workbook): ParseResult {
    const sheet = wb.sheets.find((s) => findHeader(s) !== null);
    const header = sheet && findHeader(sheet);
    if (!sheet || !header) throw new Error('No header row found');
    const rows: RawTxn[] = [];
    const errors: RowError[] = [];
    for (let i = header.index + 1; i < sheet.rows.length; i++) {
      const cells = sheet.rows[i]!;
      if (cells.every(isBlank)) continue;
      const row = i + 1;
      const date = parseDate(cells[header.cols.date!] ?? null);
      if (date === null) {
        errors.push({ row, code: 'ROW_INVALID_DATE' });
        continue;
      }
      const amount = amountOf(cells, header.cols);
      if (amount === null) {
        errors.push({ row, code: 'ROW_INVALID_AMOUNT' });
        continue;
      }
      const description = cells[header.cols.description!];
      if (isBlank(description)) {
        errors.push({ row, code: 'ROW_MISSING_DESCRIPTION' });
        continue;
      }
      rows.push({ row, date, amount, description: String(description) });
    }
    return { rows, errors };
  },
};
