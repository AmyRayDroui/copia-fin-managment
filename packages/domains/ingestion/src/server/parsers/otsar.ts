import { sum } from '@hl/money';
import { ROW_ERROR, type RowError } from '../../shared/index.js';
import type { Cell, Sheet, Workbook } from '../workbook.js';
import type { Parser, ParseResult, RawTxn } from './parser.js';
import { isBlank, parseAmount, parseDate } from './values.js';

/**
 * Bank Otsar Ha-Hayal (בנק אוצר החייל) current-account export: the "movements" xlsx from the web account.
 *
 * One worksheet with one table: a title block (report title, account number and print time, the period),
 * the header, then one row per movement, oldest first, to the end of the sheet (no footer or total row).
 * The table does not start in the first column and the header reads right to left (balance first, date
 * last); columns are found by header label, never by position or sheet name. The description label is
 * padded with spaces, which the label match ignores.
 *
 * - **Amount** comes from two unsigned columns, credit (`זכות`) and debit (`חובה`), exactly one filled per
 *   row. `credit - debit` is the signed amount (negative = expense); in the sample it reproduces the running
 *   balance (`יתרה`) row after row, which is why the sign is not the other way round. The balance itself is
 *   not read: a few rows carry a 0 instead of a running figure. There is no currency column; amounts are in
 *   the account's currency. A negative in either column is a row error rather than a guess at the sign.
 * - **Date** is the movement date (`תאריך`), stored as an Excel date. The value date (`תאריך ערך`) equalled it in
 *   every sample row, so it is only part of the table's fingerprint. Each row is dated by its own movement
 *   (nothing quotes an earlier purchase date, as card instalments do), so distinct movements keep distinct
 *   dedupe keys (SPEC §6); identical ones on the same day are told apart by the occurrence index.
 * - **Row numbers** continue across worksheets that hold a table, which keeps them unique and ordered in the
 *   error report; for the first table they are the spreadsheet rows.
 */

const LABEL = {
  date: 'תאריך',
  valueDate: 'תאריך ערך',
  description: 'תיאור',
  reference: 'אסמכתא',
  type: 'סוג פעולה',
  debit: 'חובה',
  credit: 'זכות',
} as const;
type Column = keyof typeof LABEL;
type Columns = Record<Column, number>;

/** Every label identifies the table: the generic parser already reads any date/description/debit/credit file. */
const COLUMNS = Object.keys(LABEL) as Column[];
const HEADER_SCAN_ROWS = 10;

/** Cell text without bidi marks and with whitespace collapsed; `''` for anything but a string. */
const text = (c: Cell | undefined) =>
  typeof c === 'string'
    ? c
        .replace(/[‎‏‪-‮]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '';

interface Table {
  /** Index of the header row. */
  header: number;
  cols: Columns;
}

function findTable(sheet: Sheet): Table | null {
  for (let i = 0; i < Math.min(sheet.rows.length, HEADER_SCAN_ROWS); i++) {
    const cols: Partial<Columns> = {};
    sheet.rows[i]!.forEach((cell, index) => {
      const label = text(cell);
      for (const c of COLUMNS)
        if (cols[c] === undefined && LABEL[c] === label) cols[c] = index;
    });
    if (COLUMNS.every((c) => cols[c] !== undefined))
      return { header: i, cols: cols as Columns };
  }
  return null;
}

/** One side of the movement: 0 when empty, null when not an unsigned amount. */
function side(cell: Cell): number | null {
  if (isBlank(cell)) return 0;
  const n = parseAmount(cell);
  return n === null || n < 0 ? null : n;
}

function readRow(cells: Cell[], cols: Columns, row: number): RawTxn | RowError {
  const at = (c: Column): Cell => cells[cols[c]] ?? null;
  const date = parseDate(at('date'));
  if (date === null) return { row, code: ROW_ERROR.INVALID_DATE };
  const credit = side(at('credit'));
  const debit = side(at('debit'));
  if (
    credit === null ||
    debit === null ||
    (isBlank(at('credit')) && isBlank(at('debit')))
  )
    return { row, code: ROW_ERROR.INVALID_AMOUNT };
  const description = at('description');
  if (isBlank(description)) return { row, code: ROW_ERROR.MISSING_DESCRIPTION };
  return {
    row,
    date,
    amount: sum([credit, -debit]),
    description: String(description),
  };
}

export const otsarParser: Parser = {
  id: 'otsar',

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
        const parsed = readRow(cells, table.cols, offset + i + 1);
        if ('code' in parsed) errors.push(parsed);
        else rows.push(parsed);
      }
      offset += sheet.rows.length;
    }
    if (tables === 0)
      throw new Error('No Otsar Ha-Hayal movements table found');
    return { rows, errors };
  },
};
