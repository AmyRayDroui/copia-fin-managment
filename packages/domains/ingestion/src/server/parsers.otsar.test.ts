// FAKE data only (see testing.ts): the structure mirrors a real Otsar Ha-Hayal export, none of the content does.
import { round2, sum } from '@hl/money';
import { describe, expect, it } from 'vitest';
import { maxParser } from './parsers/max.js';
import { otsarParser } from './parsers/otsar.js';
import { ParserRegistry } from './parsers/registry.js';
import { dedupeKeys, normalize } from './pipeline.js';
import {
  FAKE_ROWS,
  OTSAR_FAKE,
  OTSAR_FAKE_NEXT,
  OTSAR_HEADER,
  maxBuffer,
  otsarBuffer,
  otsarTable,
  xlsxBuffer,
  type OtsarFakeTxn,
} from './testing.js';
import { loadWorkbook, type Cell, type Workbook } from './workbook.js';

const load = async (txns?: OtsarFakeTxn[]) =>
  loadWorkbook(await otsarBuffer(txns), '.xlsx');

const sheet = (rows: Cell[][]): Workbook => ({
  sheets: [{ name: 's', rows }],
});

const day = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

/** A data row in the real column order; override only what a test cares about. */
const base: Record<string, Cell> = {
  date: day('2026-01-03'),
  valueDate: day('2026-01-03'),
  credit: null,
  debit: 10,
  description: 'x',
};
const line = (o: Record<string, Cell> = {}): Cell[] => {
  const v = { ...base, ...o };
  return [
    null,
    0,
    v.valueDate!,
    v.credit!,
    v.debit!,
    v.description!,
    '10001',
    '100',
    v.date!,
  ];
};
/** One table: a title block, the header on row 3, then these rows (the first is row 4). */
const table = (...rows: Cell[][]): Workbook =>
  sheet([['title'], ['account'], OTSAR_HEADER, ...rows]);

describe('otsar parser', () => {
  it('parses an xlsx export into signed, dated rows (credit - debit, movement date)', async () => {
    const wb = await load();
    expect(otsarParser.detect(wb)).toBe(true);
    // Blank line, 4-line title block and the header come first: the first movement is on row 7.
    const { rows, errors } = otsarParser.parse(wb);
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      {
        row: 7,
        date: '2026-01-02',
        amount: -1500,
        description: 'חיוב כרטיס דמה - 0000',
      },
      { row: 8, date: '2026-01-02', amount: -12.5, description: 'עמלת דמה' },
      { row: 9, date: '2026-01-02', amount: -12.5, description: 'עמלת דמה' },
      {
        row: 10,
        date: '2026-01-05',
        amount: 9000,
        description: 'שכר עבודה דמה',
      },
      // the cheque's value date is two days later; the movement date is the one kept
      { row: 11, date: '2026-01-10', amount: -250.1, description: 'שיק דמה' },
      {
        row: 12,
        date: '2026-01-15',
        amount: -80,
        description: 'הוראת קבע דמה',
      },
      {
        row: 13,
        date: '2026-01-20',
        amount: 3.75,
        description: 'ריבית דמה 01/26',
      },
    ]);
    // The sign is the one that reproduces the file's own running balance.
    const balance = wb.sheets[0]!.rows.slice(6).map((r) => r[1] as number);
    expect(sum(rows.map((r) => r.amount))).toBe(
      round2(balance.at(-1)! - 10_000),
    );
  });

  it('is auto-detected ahead of the generic parser and leaves other files to their parsers', async () => {
    const registry = new ParserRegistry();
    const otsar = await load();
    expect(registry.select(otsar).id).toBe('otsar');
    expect(registry.select(otsar, 'generic').id).toBe('generic');
    expect(maxParser.detect(otsar)).toBe(false);

    const max = await loadWorkbook(await maxBuffer(), '.xlsx');
    expect(otsarParser.detect(max)).toBe(false);
    expect(registry.select(max).id).toBe('max');

    // Any Hebrew debit/credit export is the generic parser's unless it has all of Otsar's columns.
    const plain = sheet([
      ['תאריך', 'תיאור', 'חובה', 'זכות'],
      ['03/01/2026', 'x', 10, null],
    ]);
    expect(otsarParser.detect(plain)).toBe(false);
    expect(registry.select(plain).id).toBe('generic');
    const english = await loadWorkbook(await xlsxBuffer(FAKE_ROWS), '.xlsx');
    expect(otsarParser.detect(english)).toBe(false);
  });

  it('finds columns by header label, whatever the order, bidi marks, padding or title length', () => {
    const reversed = (r: Cell[]) => [...r].reverse();
    const wb = sheet([
      [],
      ['title'],
      ['account'],
      ['count'],
      ['period'],
      ['filter'],
      ['more'],
      reversed(OTSAR_HEADER).map((h) =>
        typeof h === 'string' ? `‏ ${h.replace(' ', '  ')} ` : h,
      ),
      reversed(line({ date: day('2026-02-03'), debit: 83.33 })),
    ]);
    expect(otsarParser.parse(wb).rows).toEqual([
      { row: 9, date: '2026-02-03', amount: -83.33, description: 'x' },
    ]);
  });

  it('reports bad rows by code, skips blank rows and keeps zero as 0', () => {
    const wb = table(
      line({ date: 'not a date' }), // 4
      line({ credit: null, debit: null }), // 5: no amount at all
      line({ debit: 'abc' }), // 6
      line({ debit: -5 }), // 7: the columns are unsigned, so a sign is not guessed
      line({ credit: -5, debit: null }), // 8
      line({ description: '  ' }), // 9
      [], // 10: blank
      [null, 1, day('2026-01-03'), null, 5, 'x'], // 11: a short row, the date cell is missing
      line({ debit: '1,234.50' }), // 12: text amounts are fine
      line({ credit: 20, debit: 5 }), // 13: both filled: the net
      line({ credit: 0, debit: null }), // 14
      line({ credit: null, debit: 0 }), // 15
    );
    const { rows, errors } = otsarParser.parse(wb);
    expect(errors).toEqual([
      { row: 4, code: 'ROW_INVALID_DATE' },
      { row: 5, code: 'ROW_INVALID_AMOUNT' },
      { row: 6, code: 'ROW_INVALID_AMOUNT' },
      { row: 7, code: 'ROW_INVALID_AMOUNT' },
      { row: 8, code: 'ROW_INVALID_AMOUNT' },
      { row: 9, code: 'ROW_MISSING_DESCRIPTION' },
      { row: 11, code: 'ROW_INVALID_DATE' },
    ]);
    expect(rows.map((r) => [r.row, r.amount])).toEqual([
      [12, -1234.5],
      [13, 15],
      [14, 0],
      [15, 0],
    ]);
    expect(rows.slice(2).every((r) => Object.is(r.amount, 0))).toBe(true); // never -0
  });

  it('reads every worksheet that holds a table, with row numbers that stay unique', () => {
    const second: Cell[][] = otsarTable(OTSAR_FAKE.slice(2, 3));
    second[6] = line({ date: 'junk' });
    const wb: Workbook = {
      sheets: [
        { name: 'notes', rows: [['nothing', 'here']] },
        { name: 'a', rows: otsarTable(OTSAR_FAKE.slice(0, 2)) },
        { name: 'b', rows: second },
      ],
    };
    // The first table is 9 rows long (blank, title block, header, 2 movements, blank).
    const { rows, errors } = otsarParser.parse(wb);
    expect(rows.map((r) => r.row)).toEqual([7, 8]);
    expect(errors).toEqual([{ row: 16, code: 'ROW_INVALID_DATE' }]);
  });

  it('needs every column but the balance, within the first 10 rows, and refuses other files', () => {
    const without = (label: string) =>
      sheet([
        OTSAR_HEADER.filter((h) => typeof h !== 'string' || h.trim() !== label),
      ]);
    expect(otsarParser.detect(without('יתרה'))).toBe(true); // the balance is never read
    for (const label of [
      'תאריך',
      'תאריך ערך',
      'זכות',
      'חובה',
      'תיאור',
      'אסמכתא',
      'סוג פעולה',
    ]) {
      expect(otsarParser.detect(without(label))).toBe(false);
      expect(() => otsarParser.parse(without(label))).toThrow(
        'No Otsar Ha-Hayal movements table',
      );
    }
    const tooLow = sheet([
      ...Array.from({ length: 10 }, () => []),
      OTSAR_HEADER,
    ]);
    for (const wb of [tooLow, sheet([]), { sheets: [] }]) {
      expect(otsarParser.detect(wb)).toBe(false);
      expect(() => otsarParser.parse(wb)).toThrow(
        'No Otsar Ha-Hayal movements table',
      );
    }
  });

  it('keeps identical same-day movements apart and reproduces keys for an overlapping export', async () => {
    const keys = async (txns: OtsarFakeTxn[]) =>
      dedupeKeys(
        'acc',
        normalize(otsarParser.parse(await load(txns)).rows).rows,
      );
    const january = await keys(OTSAR_FAKE);
    expect(new Set(january).size).toBe(7); // the two identical fees too
    const february = await keys(OTSAR_FAKE_NEXT);
    // The overlap repeats January's last two keys; the same description and amount a month later is new.
    expect(february.slice(0, 2)).toEqual(january.slice(-2));
    expect(new Set([...january, ...february]).size).toBe(9);
    // The value date is not part of the key.
    const shifted = await keys(
      OTSAR_FAKE.map((t) => ({ ...t, valueDate: '2026-02-01' })),
    );
    expect(shifted).toEqual(january);
  });
});
