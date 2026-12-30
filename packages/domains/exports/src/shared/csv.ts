export type Cell = string | number | null | undefined;

/** Makes Excel read the file as UTF-8, or Hebrew turns into gibberish. */
export const CSV_START = '\uFEFF';

/** What a spreadsheet would run as a formula instead of showing. */
const FORMULA = /^[=+\-@\t\r]/;

function cell(value: Cell): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  const text = FORMULA.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** One line (RFC 4180). Numbers stay numbers; text that looks like a formula is disarmed. */
export const csvLine = (cells: readonly Cell[]): string =>
  `${cells.map(cell).join(',')}\r\n`;
