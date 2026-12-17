// FAKE data only (see testing.ts): the structure mirrors a real Max export, none of the content does.
import { describe, expect, it } from 'vitest';
import { maxParser } from './parsers/max.js';
import { ParserRegistry, parsers } from './parsers/registry.js';
import { dedupeKeys, normalize } from './pipeline.js';
import {
  FAKE_ROWS,
  MAX_FAKE_DOMESTIC,
  MAX_FAKE_FOREIGN,
  MAX_HEADER,
  maxBuffer,
  maxTable,
  xlsxBuffer,
  xlsxSheetsBuffer,
  type MaxFakeTxn,
} from './testing.js';
import { loadWorkbook, type Cell, type Workbook } from './workbook.js';

const load = async (domestic?: MaxFakeTxn[], foreign?: MaxFakeTxn[]) =>
  loadWorkbook(await maxBuffer(domestic, foreign), '.xlsx');

const sheet = (rows: Cell[][]): Workbook => ({
  sheets: [{ name: 's', rows }],
});

/** A data row in the real column order; override only what a test cares about. */
const base: Record<string, Cell> = {
  date: '03-01-2026',
  merchant: 'x',
  type: 'רגילה',
  charge: 10,
  currency: '₪',
  chargeDate: '02-02-2026',
  notes: null,
};
const line = (o: Record<string, Cell> = {}): Cell[] => {
  const v = { ...base, ...o };
  return [
    v.date!,
    v.merchant!,
    null,
    null,
    v.type!,
    v.charge!,
    v.currency!,
    null,
    null,
    v.chargeDate!,
    v.notes!,
    null,
    null,
    null,
    null,
    null,
  ];
};
/** One table: a title block, the header on row 4, then these rows (the first is row 5). */
const table = (...rows: Cell[][]): Workbook =>
  sheet([['holder'], ['card'], ['01/2026'], MAX_HEADER, ...rows]);

describe('max parser', () => {
  it('parses both tables of an xlsx export into signed, dated rows and skips the footers', async () => {
    const wb = await load();
    expect(maxParser.detect(wb)).toBe(true);
    // The first table is 13 rows long (title, header, 6 rows, blank, total), so the second continues at 13.
    expect(maxParser.parse(wb)).toEqual({
      rows: [
        { row: 5, date: '2026-01-03', amount: -12.5, description: 'קפה דוגמה' },
        { row: 6, date: '2026-01-03', amount: -12.5, description: 'קפה דוגמה' },
        { row: 7, date: '2026-01-20', amount: -80, description: 'סופר לדוגמה' },
        // instalment plans: the charge date, the instalment (not the purchase) amount
        {
          row: 8,
          date: '2026-02-02',
          amount: -83.33,
          description: 'ריהוט דמה',
        },
        { row: 9, date: '2026-02-02', amount: -150, description: 'מחשבים דמה' },
        // a refund comes back positive
        { row: 10, date: '2026-01-30', amount: 25, description: 'החזר דמה' },
        // foreign table: the ₪ charge, not the $ original
        {
          row: 18,
          date: '2026-01-05',
          amount: -345.6,
          description: '  Demo Stream            Inc   ',
        },
        { row: 19, date: '2026-01-06', amount: -20, description: 'Shop Demo' },
      ],
      errors: [],
    });
  });

  it('is auto-detected ahead of the generic parser, which still takes everything else', async () => {
    expect(parsers.map((p) => p.id)).toEqual(['max', 'otsar', 'generic']);
    const registry = new ParserRegistry();
    const max = await load();
    expect(registry.select(max).id).toBe('max');
    expect(registry.select(max, 'generic').id).toBe('generic');
    const plain = await loadWorkbook(await xlsxBuffer(FAKE_ROWS), '.xlsx');
    expect(maxParser.detect(plain)).toBe(false);
    expect(registry.select(plain).id).toBe('generic');
  });

  it('cleans padded merchant names in the pipeline, as it does for any parser', async () => {
    const { rows } = normalize(maxParser.parse(await load()).rows);
    expect(rows.map((r) => r.description)).toContain('Demo Stream Inc');
  });

  it('dates instalment plans by charge date (by type or by note) and everything else by purchase date', () => {
    const wb = table(
      line({ type: 'תשלומים', date: '01-06-2020' }),
      line({ type: 'קרדיט', date: '01-06-2020' }),
      line({ notes: 'תשלום 2 מתוך 3', date: '01-06-2020' }),
      line({ type: 'סוג חדש', date: '01-06-2020', notes: 'הוראת קבע' }),
    );
    expect(maxParser.parse(wb).rows.map((r) => r.date)).toEqual([
      '2026-02-02',
      '2026-02-02',
      '2026-02-02',
      '2020-06-01',
    ]);
  });

  it('works without the optional type and notes columns', () => {
    const wb = sheet([
      ['תאריך עסקה', 'שם בית העסק', 'סכום חיוב', 'מטבע חיוב', 'תאריך חיוב'],
      ['03-01-2026', 'x', 10, '₪', '02-02-2026'],
    ]);
    expect(maxParser.parse(wb).rows).toEqual([
      { row: 2, date: '2026-01-03', amount: -10, description: 'x' },
    ]);
  });

  it('finds columns by header label, whatever the order, bidi marks or spacing', () => {
    const reversed = (r: Cell[]) => [...r].reverse();
    const wb = sheet([
      ['holder'],
      [],
      reversed(MAX_HEADER).map((h) =>
        typeof h === 'string' ? `‏ ${h.replace(' ', '  ')} ` : h,
      ),
      reversed(line({ type: 'תשלומים', date: '01-06-2020', charge: 83.33 })),
      ['סך הכל'],
    ]);
    expect(maxParser.parse(wb).rows).toEqual([
      { row: 4, date: '2026-02-02', amount: -83.33, description: 'x' },
    ]);
  });

  it('reports bad rows by code, skips blank rows and ignores everything after the total', () => {
    const wb = table(
      line({ date: 'not a date' }), // 5
      line({ currency: '$' }), // 6
      line({ charge: 'abc' }), // 7
      line({ merchant: '  ' }), // 8
      [], // 9: blank
      line({ type: 'תשלומים', chargeDate: null }), // 10: an instalment needs its charge date
      line({ type: 'תשלומים', date: null }), // 11: ...but not the purchase date
      line({ currency: null }), // 12
      line({ charge: '12.50', currency: 'ש"ח' }), // 13: text amounts and ש"ח are fine
      line({ charge: 0 }), // 14
      ['סך הכל'],
      ['1.00₪'],
      line({ date: 'junk' }),
    );
    const { rows, errors } = maxParser.parse(wb);
    expect(errors).toEqual([
      { row: 5, code: 'ROW_INVALID_DATE' },
      { row: 6, code: 'ROW_UNSUPPORTED_CURRENCY' },
      { row: 7, code: 'ROW_INVALID_AMOUNT' },
      { row: 8, code: 'ROW_MISSING_DESCRIPTION' },
      { row: 10, code: 'ROW_INVALID_DATE' },
      { row: 12, code: 'ROW_UNSUPPORTED_CURRENCY' },
    ]);
    expect(rows.map((r) => [r.row, r.amount])).toEqual([
      [11, -10],
      [13, -12.5],
      [14, 0],
    ]);
    expect(Object.is(rows[2]!.amount, 0)).toBe(true); // never -0
  });

  it('keeps error row numbers unique across the two tables', async () => {
    const wb = await load(MAX_FAKE_DOMESTIC, [
      { ...MAX_FAKE_FOREIGN[0]!, date: 'not a date' },
    ]);
    expect(maxParser.parse(wb).errors).toEqual([
      { row: 18, code: 'ROW_INVALID_DATE' },
    ]);
  });

  it('reads a lone table, skipping worksheets that are not one', async () => {
    const buf = await xlsxSheetsBuffer([
      { name: 'notes', rows: [['nothing', 'here']] },
      { name: 'foreign', rows: maxTable(MAX_FAKE_FOREIGN) },
    ]);
    const wb = await loadWorkbook(buf, '.xlsx');
    expect(maxParser.parse(wb).rows.map((r) => r.row)).toEqual([5, 6]);
  });

  it('does not detect other files, and refuses to parse them', () => {
    const noAmount = sheet([
      ['תאריך עסקה', 'שם בית העסק', 'מטבע חיוב', 'תאריך חיוב'],
    ]);
    // the header must be in the first 10 rows
    const tooLow = sheet([...Array.from({ length: 10 }, () => []), MAX_HEADER]);
    for (const wb of [noAmount, tooLow, sheet([]), { sheets: [] }]) {
      expect(maxParser.detect(wb)).toBe(false);
      expect(() => maxParser.parse(wb)).toThrow('No Max transaction table');
    }
  });

  it('gives every instalment of a plan its own dedupe key and reproduces the keys on re-import', async () => {
    const keys = async (domestic: MaxFakeTxn[]) =>
      dedupeKeys(
        'acc',
        normalize(maxParser.parse(await load(domestic, [])).rows).rows,
      );
    const january = await keys(MAX_FAKE_DOMESTIC);
    // The next statement: the same two plans, one instalment further, same purchase date and amount.
    const february = await keys(
      MAX_FAKE_DOMESTIC.filter((t) => t.type).map((t) => ({
        ...t,
        notes: t.notes!.replace(/\d+ מתוך/, (m) => `${parseInt(m) + 1} מתוך`),
        chargeDate: '02-03-2026',
      })),
    );
    expect(new Set(january).size).toBe(6); // the two identical coffees too
    expect(new Set([...january, ...february]).size).toBe(8);
    expect(await keys(MAX_FAKE_DOMESTIC)).toEqual(january);
  });
});
