import { describe, expect, it } from 'vitest';
import {
  billNews,
  CODE_LENGTH,
  envelope,
  formatCode,
  normalizeCode,
  pairResponse,
  tripCompleted,
  type BillDue,
} from './index.js';

describe('pairing codes', () => {
  it('are read out in groups, and typed in any way', () => {
    const code = formatCode(Array.from({ length: CODE_LENGTH }, (_, i) => i));
    expect(code).toMatch(/^[2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4}$/);
    expect(normalizeCode(` ${code.toLowerCase().replaceAll('-', ' ')} `)).toBe(
      code.replaceAll('-', ''),
    );
  });
});

describe('contract', () => {
  const trip = {
    tripRef: 'trip-1',
    date: '2027-01-10',
    store: 'Demo Market',
    total: { amount: '184.90', currency: 'ILS' },
  };

  it('takes a trip, and ignores fields it does not know', () => {
    expect(tripCompleted.parse({ ...trip, coupon: 1 })).toEqual(trip);
    expect(
      tripCompleted.parse({ ...trip, store: undefined }).store,
    ).toBeUndefined();
  });

  it.each([
    [{ tripRef: '' }],
    [{ date: '2027-02-30' }],
    [{ date: '10/01/2027' }],
    [{ store: 'x'.repeat(201) }],
    [{ total: { amount: 184.9, currency: 'ILS' } }],
    [{ total: { amount: '184.9', currency: 'ILS' } }],
    [{ total: { amount: '-184.90', currency: 'ILS' } }],
    [{ total: { amount: '184.90', currency: 'ils' } }],
  ])('refuses %j', (over) => {
    expect(tripCompleted.safeParse({ ...trip, ...over }).success).toBe(false);
  });

  it('needs an id to recognise a repeated event', () => {
    const event = { specversion: '1', type: 't', source: 's', data: {} };
    expect(envelope.safeParse({ ...event, id: 'x' }).success).toBe(false);
  });

  it('does not let the other app choose a strange link id', () => {
    const secret = 'x'.repeat(40);
    for (const linkId of ['../admin', 'short', 'a/b/c/d/e/f'])
      expect(pairResponse.safeParse({ linkId, secret }).success).toBe(false);
  });
});

describe('billNews', () => {
  const today = '2027-01-15';
  const occurrence = (over = {}) => ({
    id: 'o1',
    dueDate: '2027-01-20',
    status: 'due' as 'due' | 'paid' | 'skipped',
    bill: { name: 'Demo Power', expectedAmount: 310 },
    ...over,
  });
  const told = (over: Partial<BillDue> = {}): BillDue => ({
    billRef: 'o1',
    name: 'Demo Power',
    dueDate: '2027-01-20',
    status: 'due',
    expected: { amount: '310.00', currency: 'ILS' },
    ...over,
  });

  it('tells about a due bill once, and again only when something changed', () => {
    expect(billNews([occurrence()], [], today, 'ILS')).toEqual([told()]);
    expect(billNews([occurrence()], [told()], today, 'ILS')).toEqual([]);
    expect(
      billNews(
        [occurrence({ bill: { name: 'Demo Power', expectedAmount: 320 } })],
        [told()],
        today,
        'ILS',
      ),
    ).toMatchObject([{ expected: { amount: '320.00' } }]);
    expect(billNews([occurrence()], [], today, undefined)).toEqual([
      {
        billRef: 'o1',
        name: 'Demo Power',
        dueDate: '2027-01-20',
        status: 'due',
      },
    ]);
  });

  it.each([
    ['paid', 'paid'],
    ['skipped', 'cancelled'],
  ] as const)('%s becomes %s, unless it was never told', (status, sent) => {
    const rows = [occurrence({ status })];
    expect(billNews(rows, [told()], today, 'ILS')).toMatchObject([
      { status: sent },
    ]);
    expect(billNews(rows, [], today, 'ILS')).toEqual([]);
  });

  it('cancels what is gone, once, but not what merely became old', () => {
    expect(billNews([], [told()], today, 'ILS')).toEqual([
      told({ status: 'cancelled' }),
    ]);
    expect(billNews([], [told({ status: 'cancelled' })], today, 'ILS')).toEqual(
      [],
    );
    expect(
      billNews([], [told({ dueDate: '2026-11-01' })], today, 'ILS'),
    ).toEqual([]);
  });
});
