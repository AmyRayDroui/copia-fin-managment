import { ROW_ERROR, type RowError } from '../../shared/index.js';
import type { Cell, Sheet, Workbook } from '../workbook.js';
import type { Parser, ParseResult, RawTxn } from './parser.js';
import { isBlank, parseAmount, parseDate } from './values.js';

/**
 * Max (מקס) credit-card export: the "transaction details" xlsx from the cardholder's web account.
 *
 * One table per worksheet, same columns in each: domestic ("עסקאות במועד החיוב") and foreign / FX
 * ("עסקאות חו"ל ומט"ח"). A table is a 3-line title block (holder, card, statement month), the header,
 * the rows, a blank row, then a `סך הכל` row and the total as text ("1234.56₪"). Columns are found by
 * header label and tables by their header, never by position or sheet name.
 *
 * - **Amount** is `סכום חיוב`, the charge already in ₪ (the footer total is exactly its sum, so the foreign
 *   table needs no conversion). The export lists charges as positive and refunds as negative; we flip the
 *   sign (negative = expense). A charge currency other than ₪ is a row error: amounts carry no currency.
 * - **Date** is the purchase date (`תאריך עסקה`), except for instalment plans (type `תשלומים` / `קרדיט`,
 *   "תשלום 3 מתוך 12"), which use the charge date. Their purchase date is the original one (up to years back),
 *   so using it would rewrite past months' totals and give every instalment of a plan the same dedupe
 *   key (SPEC §6), so all but the first would be silently dropped as duplicates.
 * - **Row numbers** continue across tables (the second starts after the last row of the first), which keeps
 *   them unique and ordered in the error report; for the first table they are the spreadsheet rows.
 */

const LABEL = {
  date: 'תאריך עסקה',
  merchant: 'שם בית העסק',
  type: 'סוג עסקה',
  amount: 'סכום חיוב',
  currency: 'מטבע חיוב',
  chargeDate: 'תאריך חיוב',
  notes: 'הערות',
} as const;
type Column = keyof typeof LABEL;
type Columns = Partial<Record<Column, number>>;

/** What identifies a Max table; `type` and `notes` only refine the date choice. */
const REQUIRED: readonly Column[] = [
  'date',
  'merchant',
  'amount',
  'currency',
  'chargeDate',
];
const HEADER_SCAN_ROWS = 10;
const TOTAL_LABEL = 'סך הכל';
const INSTALMENT_TYPES = ['תשלומים', 'קרדיט'];
const INSTALMENT_NOTE = /תשלום\s+\d+\s+מתוך\s+\d+/;
const SHEKEL = /^(₪|ש"ח|ils|nis)$/i;

/** Cell text without bidi marks and with whitespace collapsed; `''` for anything but a string. */
const text = (c: Cell | undefined) =>
  typeof c === 'string'
    ? c
        .replace(/[‎‏‪-‮]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '';

const at = (cells: Cell[], column: number | undefined): Cell =>
  column === undefined ? null : (cells[column] ?? null);

interface Table {
  /** Index of the header row. */
  header: number;
  cols: Columns;
}

function findTable(sheet: Sheet): Table | null {
  for (let i = 0; i < Math.min(sheet.rows.length, HEADER_SCAN_ROWS); i++) {
    const cols: Columns = {};
    sheet.rows[i]!.forEach((cell, index) => {
      const label = text(cell);
      for (const c of Object.keys(LABEL) as Column[])
        if (cols[c] === undefined && LABEL[c] === label) cols[c] = index;
    });
    if (REQUIRED.every((c) => cols[c] !== undefined))
      return { header: i, cols };
  }
  return null;
}

function readRow(cells: Cell[], cols: Columns, row: number): RawTxn | RowError {
  const instalment =
    INSTALMENT_TYPES.includes(text(at(cells, cols.type))) ||
    INSTALMENT_NOTE.test(text(at(cells, cols.notes)));
  const date = parseDate(at(cells, instalment ? cols.chargeDate : cols.date));
  if (date === null) return { row, code: ROW_ERROR.INVALID_DATE };
  if (!SHEKEL.test(text(at(cells, cols.currency))))
    return { row, code: ROW_ERROR.UNSUPPORTED_CURRENCY };
  const charge = parseAmount(at(cells, cols.amount));
  if (charge === null) return { row, code: ROW_ERROR.INVALID_AMOUNT };
  const merchant = at(cells, cols.merchant);
  if (isBlank(merchant)) return { row, code: ROW_ERROR.MISSING_DESCRIPTION };
  // `0 -` rather than a unary minus: a zero charge must not become -0.
  return { row, date, amount: 0 - charge, description: String(merchant) };
}

export const maxParser: Parser = {
  id: 'max',

  detect: (wb: Workbook) => wb.sheets.some((s) => findTable(s) !== null),

  parse(wb: Workbook): ParseResult {
    const rows: RawTxn[] = [];
    const errors: RowError[] = [];
    let tables = 0;
    let offset = 0;
    for (const sheet of wb.sheets) {
      const table = findTable(sheet);
      if (!table) continue;
      tables++;
      for (let i = table.header + 1; i < sheet.rows.length; i++) {
        const cells = sheet.rows[i]!;
        if (cells.every(isBlank)) continue;
        // The footer (`סך הכל`, then the total as text) ends the table; the label is the row's first cell.
        if (text(cells.find((c) => !isBlank(c))) === TOTAL_LABEL) break;
        const parsed = readRow(cells, table.cols, offset + i + 1);
        if ('code' in parsed) errors.push(parsed);
        else rows.push(parsed);
      }
      offset += sheet.rows.length;
    }
    if (tables === 0) throw new Error('No Max transaction table found');
    return { rows, errors };
  },
};
