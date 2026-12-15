import { describe, expect, it } from 'vitest';
import { genericParser } from './parsers/generic.js';
import { ParserRegistry, parsers } from './parsers/registry.js';
import { parseAmount, parseDate } from './parsers/values.js';
import { FAKE_ROWS, xlsxBuffer } from './testing.js';
import { loadWorkbook, parseCsv, type Workbook } from './workbook.js';

describe('parseAmount', () => {
  it.each([
    ['1,234.56', 1234.56],
    ['1.234,56', 1234.56],
    ['12,5', 12.5],
    ['12.5', 12.5],
    ['1,234', 1234],
    ['1.234', 1234],
    ['1,234,567', 1234567],
    ['0,5', 0.5],
    ['.50', 0.5],
    ['-12.34', -12.34],
    ['+12.34', 12.34],
    ['−12.34', -12.34],
    ['(1,234.56)', -1234.56],
    ['12.34-', -12.34],
    ['₪ 1,000.10', 1000.1],
    ['1,000.10 ש"ח', 1000.1],
    ['‏-45,90‎', -45.9],
    ['12.345,678', 12345.68],
    [' 7 ', 7],
    ['0.1', 0.1],
  ])('parses %j as %d', (text, expected) => {
    expect(parseAmount(text)).toBe(expected);
  });

  it('accepts numbers (rounded to 2 decimals) and rejects the rest', () => {
    expect(parseAmount(-12.345)).toBe(-12.35);
    expect(parseAmount(Number.NaN)).toBeNull();
    expect(parseAmount(null)).toBeNull();
    expect(parseAmount(true)).toBeNull();
    expect(parseAmount(new Date())).toBeNull();
    for (const bad of ['', 'abc', '12a', '--5', '1,2,x', '(', '-']) {
      expect(parseAmount(bad)).toBeNull();
    }
  });
});

describe('parseDate', () => {
  it.each([
    ['05/03/2026', '2026-03-05'],
    ['5.3.2026', '2026-03-05'],
    ['05-03-26', '2026-03-05'],
    ['31/12/2025 14:30', '2025-12-31'],
    ['2026-03-05', '2026-03-05'],
    ['2026-03-05T10:00:00Z', '2026-03-05'],
    ['‏05/03/2026', '2026-03-05'],
  ])('parses %j as %s (day first)', (text, expected) => {
    expect(parseDate(text)).toBe(expected);
  });

  it('handles Date objects (UTC), Excel serials and invalid input', () => {
    expect(parseDate(new Date('2026-03-05T00:00:00Z'))).toBe('2026-03-05');
    expect(parseDate(46086)).toBe('2026-03-05');
    expect(parseDate(5)).toBeNull();
    expect(parseDate(new Date('x'))).toBeNull();
    expect(parseDate(null)).toBeNull();
    for (const bad of [
      '31/02/2026',
      '13/13/2026',
      'yesterday',
      '',
      '01/01/1800',
    ])
      expect(parseDate(bad)).toBeNull();
  });
});

describe('parseCsv / loadWorkbook', () => {
  it('reads quotes, doubled quotes, CRLF, BOM and a semicolon delimiter', () => {
    expect(parseCsv('﻿a;b\r\n"x;y";"he said ""hi"""\r\n')).toEqual([
      ['a', 'b'],
      ['x;y', 'he said "hi"'],
    ]);
    expect(parseCsv('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseCsv('a\tb\n1\t2\r3\t4')).toEqual([
      ['a', 'b'],
      ['1', '2'],
      ['3', '4'],
    ]);
    expect(parseCsv('')).toEqual([]);
  });

  it('decodes UTF-8 and falls back to windows-1255 Hebrew', async () => {
    const utf8 = await loadWorkbook(Buffer.from('תאריך,תיאור\n'), '.csv');
    expect(utf8.sheets[0]!.rows[0]).toEqual(['תאריך', 'תיאור']);
    // "שלום" in windows-1255
    const legacy = Buffer.from([0xf9, 0xec, 0xe5, 0xed, 0x0a]);
    const wb = await loadWorkbook(legacy, '.csv');
    expect(wb.sheets[0]!.rows[0]).toEqual(['שלום']);
  });

  it('reads an xlsx: dates, numbers, rich text, formula results, gaps', async () => {
    const buf = await xlsxBuffer([
      ['Date', 'Description', 'Amount'],
      [new Date('2026-03-05T00:00:00Z'), 'Cafe', -12.5],
      [],
      [null, 'x', 1],
    ]);
    const wb = await loadWorkbook(buf, '.xlsx');
    expect(wb.sheets[0]!.rows[1]).toEqual([
      new Date('2026-03-05T00:00:00Z'),
      'Cafe',
      -12.5,
    ]);
    expect(wb.sheets[0]!.rows[2]).toEqual([]);
    expect(wb.sheets[0]!.rows[3]).toEqual([null, 'x', 1]);
  });
});

const sheet = (rows: Workbook['sheets'][0]['rows']): Workbook => ({
  sheets: [{ name: 's', rows }],
});

describe('generic parser', () => {
  it('parses an English xlsx fixture into normalized rows', async () => {
    const wb = await loadWorkbook(await xlsxBuffer(FAKE_ROWS), '.xlsx');
    expect(genericParser.detect(wb)).toBe(true);
    expect(genericParser.parse(wb)).toEqual({
      rows: [
        { row: 2, date: '2026-03-05', amount: -12.5, description: 'Cafe Roma' },
        { row: 3, date: '2026-03-05', amount: -12.5, description: 'Cafe Roma' },
        {
          row: 4,
          date: '2026-03-06',
          amount: -1234.56,
          description: 'שופרסל דיל',
        },
        {
          row: 5,
          date: '2026-03-07',
          amount: 10000,
          description: 'Salary ACME',
        },
      ],
      errors: [],
    });
  });

  it('parses a Hebrew-header CSV with comma decimals, debit/credit columns and a title block', () => {
    const wb = sheet([
      ['דוח תנועות', null, null, null],
      [null, null, null, null],
      ['תאריך עסקה', 'שם בית עסק', 'חובה', 'זכות'],
      ['05/03/2026', 'קפה גרג', '45,50', null],
      ['06/03/2026', 'החזר', null, '10,00'],
      ['07/03/2026', 'משהו', '5', '1'],
    ]);
    expect(genericParser.detect(wb)).toBe(true);
    expect(genericParser.parse(wb).rows).toEqual([
      { row: 4, date: '2026-03-05', amount: -45.5, description: 'קפה גרג' },
      { row: 5, date: '2026-03-06', amount: 10, description: 'החזר' },
      { row: 6, date: '2026-03-07', amount: -4, description: 'משהו' },
    ]);
  });

  it('reports bad rows by code and skips blank rows', () => {
    const wb = sheet([
      ['Date', 'Details', 'Amount'],
      ['not a date', 'a', '1'],
      ['01/02/2026', 'b', 'abc'],
      ['01/02/2026', '  ', '1'],
      [null, null, null],
      ['01/02/2026', 'ok', '(2.00)'],
      ['01/02/2026', 'debit-only', null],
    ]);
    expect(genericParser.parse(wb)).toEqual({
      rows: [{ row: 6, date: '2026-02-01', amount: -2, description: 'ok' }],
      errors: [
        { row: 2, code: 'ROW_INVALID_DATE' },
        { row: 3, code: 'ROW_INVALID_AMOUNT' },
        { row: 4, code: 'ROW_MISSING_DESCRIPTION' },
        { row: 7, code: 'ROW_INVALID_AMOUNT' },
      ],
    });
  });

  it('flags an unparseable debit/credit value as an amount error', () => {
    const wb = sheet([
      ['Date', 'Description', 'Debit', 'Credit'],
      ['01/02/2026', 'x', 'zzz', null],
    ]);
    expect(genericParser.parse(wb).errors).toEqual([
      { row: 2, code: 'ROW_INVALID_AMOUNT' },
    ]);
  });

  it('does not detect files without a header, and refuses to parse them', () => {
    const wb = sheet([
      ['foo', 'bar'],
      ['1', '2'],
    ]);
    expect(genericParser.detect(wb)).toBe(false);
    expect(() => genericParser.parse(wb)).toThrow('No header row');
    expect(genericParser.detect({ sheets: [] })).toBe(false);
  });
});

describe('ParserRegistry', () => {
  const wb = sheet([['Date', 'Description', 'Amount']]);

  it('lists ids and auto-detects, with source-specific parsers first', () => {
    const registry = new ParserRegistry();
    expect(registry.ids()).toEqual(parsers.map((p) => p.id));
    expect(registry.select(wb).id).toBe('generic');
    const special = {
      id: 'bank-x',
      detect: () => true,
      parse: () => ({ rows: [], errors: [] }),
    };
    const custom = new ParserRegistry([special, genericParser]);
    expect(custom.select(wb).id).toBe('bank-x');
    expect(custom.select(wb, 'generic').id).toBe('generic');
  });

  it('throws for an unknown source or an unrecognized file', () => {
    const registry = new ParserRegistry();
    expect(registry.has('generic')).toBe(true);
    expect(registry.has('nope')).toBe(false);
    expect(() => registry.select(wb, 'nope')).toThrow('Unknown source');
    expect(() => registry.select(sheet([['x']]))).toThrow('No parser');
  });
});
