import { describe, expect, it } from 'vitest';
import {
  billsRange,
  daysBetween,
  dueDates,
  everyKey,
  findRecurring,
  fromBillForm,
  groupOccurrences,
  isDay,
  isShortMonthEnd,
  matchPayments,
  paysBill,
  shiftDays,
  toBillForm,
  whenDue,
  type Charge,
  type Payable,
  type Payment,
  type Schedule,
} from './index.js';

const schedule = (over: Partial<Schedule> = {}): Schedule => ({
  startsOn: '2026-01-31',
  dayOfMonth: 31,
  everyMonths: 1,
  endsOn: null,
  ...over,
});

describe('dates', () => {
  it('knows real days only', () => {
    expect(['2028-02-29', '2026-02-29', '2026-13-01', 'x'].map(isDay)).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(shiftDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-03-28', '2026-04-02')).toBe(5);
  });
});

describe('dueDates', () => {
  it('uses the last day of shorter months, and returns to the 31st', () => {
    expect(dueDates(schedule(), '2026-01-01', '2026-06-30')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
      '2026-06-30',
    ]);
  });

  it.each([
    [29, ['2028-01-29', '2028-02-29', '2028-03-29']],
    [30, ['2028-01-30', '2028-02-29', '2028-03-30']],
  ])('day %i in a leap year', (dayOfMonth, expected) => {
    const startsOn = expected[0]!;
    expect(
      dueDates(schedule({ startsOn, dayOfMonth }), startsOn, '2028-03-31'),
    ).toEqual(expected);
  });

  it('yearly on 29 February: the 28th, except in leap years', () => {
    expect(
      dueDates(
        schedule({ startsOn: '2024-02-29', dayOfMonth: 29, everyMonths: 12 }),
        '2024-01-01',
        '2028-12-31',
      ),
    ).toEqual([
      '2024-02-29',
      '2025-02-28',
      '2026-02-28',
      '2027-02-28',
      '2028-02-29',
    ]);
  });

  it('starts, ends and is cut to the window, both ends included', () => {
    const s = schedule({
      startsOn: '2026-01-10',
      dayOfMonth: 10,
      everyMonths: 3,
      endsOn: '2026-10-10',
    });
    expect(dueDates(s, '2025-01-01', '2027-12-31')).toEqual([
      '2026-01-10',
      '2026-04-10',
      '2026-07-10',
      '2026-10-10',
    ]);
    expect(dueDates(s, '2026-04-10', '2026-07-10')).toEqual([
      '2026-04-10',
      '2026-07-10',
    ]);
    expect(dueDates(s, '2026-04-11', '2026-07-09')).toEqual([]);
  });
});

const due = (over: Partial<Payable> = {}, bill = {}): Payable => ({
  id: 'o1',
  dueDate: '2026-05-10',
  rejected: [],
  bill: {
    accountId: null,
    expectedAmount: 250,
    isEstimate: false,
    matchPattern: null,
    ...bill,
  },
  ...over,
});
const row = (over: Partial<Payment> = {}): Payment => ({
  id: 't1',
  accountId: 'bank',
  date: '2026-05-10',
  amount: -250,
  kind: 'regular',
  description: 'Power Co 05/26',
  ...over,
});

describe('paysBill', () => {
  it.each([
    [true, {}, {}],
    [true, { date: '2026-05-17' }, {}],
    [true, { date: '2026-05-03' }, {}],
    [false, { date: '2026-05-18' }, {}],
    [false, { date: '2026-05-02' }, {}],
    [false, { amount: 250 }, {}], // a refund
    [false, { amount: -250.01 }, {}],
    [false, { accountId: 'card' }, { accountId: 'bank' }],
    [true, {}, { accountId: 'bank' }],
    [false, { kind: 'transfer' }, {}],
    [true, { kind: 'transfer' }, { matchPattern: 'power' }],
    [true, {}, { matchPattern: ' POWER co' }],
    [false, {}, { matchPattern: 'water' }],
    // An estimate: 20% either way, and only with a text to look for.
    [false, {}, { isEstimate: true }],
    [true, { amount: -300 }, { isEstimate: true, matchPattern: 'power' }],
    [false, { amount: -300.01 }, { isEstimate: true, matchPattern: 'power' }],
    [true, { amount: -200 }, { isEstimate: true, matchPattern: 'power' }],
  ])('%s: row %j, bill %j', (expected, tx, bill) => {
    expect(paysBill(row(tx), due({}, bill))).toBe(expected);
  });

  it('never the same row again after someone said no', () => {
    expect(paysBill(row(), due({ rejected: ['t1'] }))).toBe(false);
  });

  it('sees through Hebrew quotes and direction marks', () => {
    expect(
      paysBill(
        row({ description: '\u200fחברת חשמל בע״מ' }),
        due({}, { matchPattern: 'בע"מ' }),
      ),
    ).toBe(true);
  });
});

describe('matchPayments', () => {
  it('two similar charges never pay the same bill, nor one charge two bills', () => {
    const bills = [due(), due({ id: 'o2', dueDate: '2026-05-12' })];
    expect(
      matchPayments(bills, [row(), row({ id: 't2', date: '2026-05-11' })]),
    ).toEqual([
      { occurrenceId: 'o1', transactionId: 't1' },
      { occurrenceId: 'o2', transactionId: 't2' },
    ]);
    expect(matchPayments(bills, [row({ date: '2026-05-12' })])).toEqual([
      { occurrenceId: 'o2', transactionId: 't1' },
    ]);
    expect(matchPayments([due()], [row(), row({ id: 't0' })])).toEqual([
      { occurrenceId: 'o1', transactionId: 't0' },
    ]);
  });

  it('prefers the closest date, then the closest amount', () => {
    const estimate = due({}, { isEstimate: true, matchPattern: 'power' });
    expect(
      matchPayments(
        [estimate],
        [
          row({ id: 'far', date: '2026-05-13' }),
          row({ id: 'off', amount: -290 }),
          row({ id: 'near', amount: -251 }),
        ],
      ),
    ).toEqual([{ occurrenceId: 'o1', transactionId: 'near' }]);
  });
});

describe('what the screens say', () => {
  it('groups by what is left to do', () => {
    const o = (dueDate: string, status: string) => ({ dueDate, status });
    const rows = [
      o('2026-05-01', 'paid'),
      o('2026-05-09', 'due'),
      o('2026-05-10', 'due'),
      o('2026-05-12', 'skipped'),
    ];
    expect(groupOccurrences(rows, '2026-05-10')).toEqual({
      overdue: [rows[1]],
      upcoming: [rows[2]],
      settled: [rows[3], rows[0]],
    });
  });

  it.each([
    ['2026-05-07', 'ago', 3],
    ['2026-05-10', 'today', 0],
    ['2026-05-11', 'tomorrow', 1],
    ['2026-05-12', 'in', 2],
  ])('%s is "%s"', (due, key, count) => {
    expect(whenDue(due, '2026-05-10')).toEqual({
      key: `bills.when.${key}`,
      count,
    });
  });

  it('names the intervals it knows', () => {
    expect([1, 12, 5].map(everyKey)).toEqual([
      'bills.every.m1',
      'bills.every.m12',
      'bills.every.other',
    ]);
  });

  it('asks about the last day only where it is unclear', () => {
    expect(
      ['2026-04-30', '2026-02-28', '2028-02-28', '2026-05-31'].map(
        isShortMonthEnd,
      ),
    ).toEqual([true, true, false, false]);
  });
});

describe('the form', () => {
  const bill = {
    name: 'Rent',
    accountId: 'bank',
    categoryId: null,
    expectedAmount: 5200.5,
    isEstimate: false,
    everyMonths: 3,
    dayOfMonth: 30,
    startsOn: '2026-02-28',
    endsOn: '2027-01-01',
    matchPattern: 'rent',
  };

  it('gives back the bill it was opened with', () => {
    expect(fromBillForm(toBillForm(bill, '2026-05-10'), bill)).toEqual(bill);
  });

  it('starts empty, today, monthly', () => {
    const form = toBillForm(undefined, '2026-05-10');
    expect(form).toMatchObject({ startsOn: '2026-05-10', everyMonths: 1 });
    expect(fromBillForm(form)).toBeUndefined();
    expect(fromBillForm({ ...form, name: ' Gym ', amount: '99,9' })).toEqual({
      name: 'Gym',
      accountId: null,
      categoryId: null,
      expectedAmount: 99.9,
      isEstimate: false,
      everyMonths: 1,
      dayOfMonth: 10,
      startsOn: '2026-05-10',
      endsOn: null,
      matchPattern: null,
    });
  });

  it.each([
    ['2026-04-30', true, 31],
    ['2026-04-30', false, 30],
    ['2026-04-29', true, 29], // not a last day: the answer is left over
  ])('%s, last day %s: day %i', (startsOn, lastDay, dayOfMonth) => {
    const form = {
      ...toBillForm(undefined, startsOn),
      name: 'x',
      amount: '1',
      lastDay,
    };
    expect(fromBillForm(form)).toMatchObject({ dayOfMonth });
    // A day that does not fit the new date is not kept.
    expect(fromBillForm(form, { dayOfMonth: 5 })).toMatchObject({ dayOfMonth });
  });

  it.each([
    { name: ' ' },
    { amount: '0' },
    { amount: 'x' },
    { startsOn: '' },
    { endsOn: '2026-01-01' },
    { endsOn: 'x' },
  ])('is not ready with %j', (over) => {
    expect(
      fromBillForm({ ...toBillForm(bill, '2026-05-10'), ...over }),
    ).toBeUndefined();
  });

  it('every screen asks for the same range', () => {
    expect(billsRange('2026-05-10')).toEqual({
      from: '2026-03-11',
      to: '2026-07-09',
    });
  });
});

describe('findRecurring', () => {
  let n = 0;
  const charge = (date: string, over: Partial<Charge> = {}): Charge => ({
    id: `c${n++}`,
    accountId: 'bank',
    date,
    amount: -99.9,
    description: 'Phone Demo',
    categoryId: null,
    ...over,
  });

  it('finds a monthly charge: next date, fixed amount, text to look for', () => {
    const found = findRecurring(
      [
        charge('2026-04-30', { description: 'Phone Demo 04/26' }),
        charge('2026-02-28', { description: 'Phone Demo 02/26' }),
        charge('2026-03-31', {
          description: 'Phone Demo 03/26',
          categoryId: 'utilities',
        }),
      ],
      '2026-05-05',
    );
    expect(found).toMatchObject([
      {
        name: 'Phone Demo 04/26',
        expectedAmount: 99.9,
        isEstimate: false,
        everyMonths: 1,
        dayOfMonth: 31,
        startsOn: '2026-05-31',
        matchPattern: 'phone demo',
        count: 3,
        accountId: 'bank',
      },
    ]);
  });

  it('allows weekends and changing amounts, and finds quarterly ones', () => {
    expect(
      findRecurring(
        [
          charge('2026-01-10', { amount: -100 }),
          charge('2026-04-13', { amount: -110 }),
          charge('2026-07-10', { amount: -105.5 }),
        ],
        '2026-07-20',
      ),
    ).toMatchObject([
      {
        everyMonths: 3,
        isEstimate: true,
        expectedAmount: 105.5,
        startsOn: '2026-10-10',
      },
    ]);
  });

  it.each([
    ['only two', ['2026-03-10', '2026-04-10'], {}],
    [
      'weekly groceries',
      ['2026-04-01', '2026-04-08', '2026-04-15', '2026-04-22'],
      {},
    ],
    ['irregular', ['2026-01-10', '2026-02-25', '2026-04-10'], {}],
    ['stopped', ['2026-01-10', '2026-02-10', '2026-03-10'], {}],
    [
      'no name to go by',
      ['2026-03-10', '2026-04-10', '2026-05-10'],
      { description: '1234/56' },
    ],
  ])('not: %s', (_why, dates, over) => {
    expect(
      findRecurring(
        dates.map((d) => charge(d, over)),
        '2026-05-12',
      ),
    ).toEqual([]);
  });

  it('not when the amounts differ by more than 20%, or across accounts', () => {
    const dates = ['2026-03-10', '2026-04-10', '2026-05-10'];
    const amounts = [-100, -130, -100];
    expect(
      findRecurring(
        dates.map((d, i) => charge(d, { amount: amounts[i]! })),
        '2026-05-12',
      ),
    ).toEqual([]);
    expect(
      findRecurring(
        dates.map((d, i) => charge(d, { accountId: `a${i}` })),
        '2026-05-12',
      ),
    ).toEqual([]);
  });
});
