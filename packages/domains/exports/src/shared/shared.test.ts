import { describe, expect, it } from 'vitest';
import { CSV_START, csvLine } from './csv.js';
import {
  csvHeader,
  csvRows,
  tables,
  valuationRows,
  type Names,
} from './tables.js';

const t = (key: string) => key.split('.').at(-1)!;
const names: Names = {
  account: (id) => `Account ${id}`,
  category: (id) => (id === 'gone' ? null : `Category ${id}`),
  holding: (id) => `Holding ${id}`,
};
const row = {
  date: '2026-01-31',
  accountId: 'a',
  description: 'Demo',
  merchant: null,
  amount: -12.5,
  currency: 'ILS',
  categoryId: 'c' as string | null,
  kind: 'regular',
  counterpartAccountId: null as string | null,
  origin: 'import',
  note: null,
};

describe('csvLine', () => {
  it('quotes only where needed, and leaves out what is not there', () => {
    expect(
      csvLine(['a', 'b,c', 'say "hi"', 'two\nlines', null, undefined, 0]),
    ).toBe('a,"b,c","say ""hi""","two\nlines",,,0\r\n');
    expect(csvLine(['שלום'])).toBe('שלום\r\n');
  });

  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1'])(
    'disarms text a spreadsheet would run: %j',
    (text) => {
      expect(csvLine([text]).replaceAll('"', '')).toBe(`'${text}\r\n`);
    },
  );

  it('keeps negative numbers as numbers', () => {
    expect(csvLine([-12.5, '-12.5'])).toBe("-12.5,'-12.5\r\n");
  });
});

describe('tables', () => {
  it('a file starts with the encoding mark and its translated columns', () => {
    const header = csvHeader(tables.goals, t);
    expect(header).toBe(`${CSV_START}name,target,targetDate,saved,follows\r\n`);
  });

  it('transactions carry names, not ids', () => {
    const lines = csvRows(
      tables.transactions,
      [
        row,
        { ...row, categoryId: null },
        { ...row, categoryId: 'gone' },
        {
          ...row,
          categoryId: null,
          kind: 'transfer',
          counterpartAccountId: 'b',
        },
      ],
      names,
      t,
    ).split('\r\n');
    expect(lines).toEqual([
      '2026-01-31,Account a,Demo,,-12.5,ILS,Category c,regular,,import,',
      '2026-01-31,Account a,Demo,,-12.5,ILS,uncategorized,regular,,import,',
      '2026-01-31,Account a,Demo,,-12.5,ILS,uncategorized,regular,,import,',
      '2026-01-31,Account a,Demo,,-12.5,ILS,,transfer,Account b,import,',
      '',
    ]);
    expect(lines[0]!.split(',')).toHaveLength(
      tables.transactions.columns.length,
    );
  });

  it('bills, values and goals', () => {
    const bill = {
      name: 'Rent',
      expectedAmount: 5000,
      isEstimate: false,
      everyMonths: 1,
      startsOn: '2026-01-01',
      endsOn: null,
      accountId: null,
      categoryId: 'c',
    };
    expect(
      csvRows(tables.bills, [bill, { ...bill, isEstimate: true }], names, t),
    ).toBe(
      'Rent,5000,no,1,2026-01-01,,,Category c\r\nRent,5000,yes,1,2026-01-01,,,Category c\r\n',
    );
    const holding = { kind: 'property', name: 'Flat', closedOn: null };
    const values = [
      { date: '2026-02-01', value: 2 },
      { date: '2026-01-01', value: 1 },
    ];
    expect(
      csvRows(
        tables.valuations,
        valuationRows([{ ...holding, valuations: values }]),
        names,
        t,
      ),
    ).toBe('Flat,property,2026-02-01,2,\r\nFlat,property,2026-01-01,1,\r\n');
    const goal = {
      name: 'Trip',
      target: 100,
      targetDate: null,
      saved: null,
      linkedAccountId: null as string | null,
      linkedHoldingId: null as string | null,
    };
    expect(
      csvRows(
        tables.goals,
        [
          goal,
          { ...goal, linkedAccountId: 'a' },
          { ...goal, linkedHoldingId: 'h' },
        ],
        names,
        t,
      ),
    ).toBe('Trip,100,,,\r\nTrip,100,,,Account a\r\nTrip,100,,,Holding h\r\n');
  });
});
