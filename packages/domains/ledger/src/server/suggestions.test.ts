import type { TenantContext } from '@hl/tenancy';
import { describe, expect, it, vi } from 'vitest';
import type { TransactionView } from './ledger.repository.js';
import type { LedgerService } from './ledger.service.js';
import type { SuggestionsRepository } from './suggestions.repository.js';
import { SuggestionsService } from './suggestions.service.js';
import {
  findSettlements,
  monthBefore,
  oneToOne,
  type CardDay,
  type CardFile,
  type Debit,
} from './suggestions.js';

const debit = (over: Partial<Debit> = {}): Debit => ({
  id: 'pay',
  accountId: 'bank',
  date: '2026-05-10',
  amount: -3000,
  ...over,
});
const file = (over: Partial<CardFile> = {}): CardFile => ({
  accountId: 'card',
  importJobId: 'job',
  from: '2026-04-02',
  to: '2026-04-28',
  total: -3000,
  count: 12,
  ...over,
});
const day = (date: string, total: number, over = {}): CardDay => ({
  accountId: 'card',
  date,
  total,
  count: 1,
  ...over,
});

describe('monthBefore', () => {
  it.each([
    ['2026-05-10', '2026-04-10'],
    ['2026-01-31', '2025-12-31'],
    ['2026-03-31', '2026-02-28'],
    ['2028-03-30', '2028-02-29'],
  ])('%s -> %s', (day, before) => expect(monthBefore(day)).toBe(before));
});

describe('oneToOne', () => {
  it('uses every row once, best pairs first', () => {
    const p = (out: string, into: string) => ({ out, into });
    expect(
      oneToOne([p('a', '1'), p('a', '2'), p('b', '1'), p('b', '2')]),
    ).toEqual([p('a', '1'), p('b', '2')]);
  });
});

describe('findSettlements', () => {
  it('matches a debit with the imported file it pays for', () => {
    expect(findSettlements([debit()], [file()], [])).toEqual([
      {
        debit: debit(),
        accountId: 'card',
        count: 12,
        from: '2026-04-02',
        to: '2026-04-28',
      },
    ]);
  });

  it.each([
    ['another total', { total: -2999.99 }],
    ['a single purchase', { count: 1 }],
    ['purchases after the payment', { to: '2026-05-11' }],
    ['a statement long before', { to: '2026-03-25' }],
    ['the same account', { accountId: 'bank' }],
  ])('not with %s', (_why, over) =>
    expect(findSettlements([debit()], [file(over)], [])).toEqual([]),
  );

  it('one file is paid once, and the latest matching file is the likely one', () => {
    const files = [file(), file({ importJobId: 'later', to: '2026-05-05' })];
    const found = findSettlements(
      [debit(), debit({ id: 'pay2' }), debit({ id: 'pay3' })],
      files,
      [],
    );
    expect(found.map((s) => [s.debit.id, s.to])).toEqual([
      ['pay', '2026-05-05'],
      ['pay2', '2026-04-28'],
    ]);
  });

  it('matches a month of purchases ending up to 15 days before, refunds included', () => {
    const days = [
      day('2026-03-26', -500), // the statement before
      day('2026-03-27', -1000.1),
      day('2026-04-10', 0.2, { count: 2 }), // a refund larger than the purchase
      day('2026-04-25', -2000.1),
      day('2026-04-28', -40), // the next statement
    ];
    expect(findSettlements([debit()], [], days)).toMatchObject([
      { accountId: 'card', count: 4, from: '2026-03-27', to: '2026-04-25' },
    ]);
    // A payment 16 days after its last purchase could belong to anything.
    expect(findSettlements([debit({ date: '2026-05-14' })], [], days)).toEqual(
      [],
    );
  });

  it('adds cents exactly', () => {
    const days = Array.from({ length: 28 }, (_, i) =>
      day(`2026-04-${String(i + 1).padStart(2, '0')}`, -0.1),
    );
    expect(findSettlements([debit({ amount: -2.8 })], [], days)).toHaveLength(
      1,
    );
  });
});

describe('SuggestionsService', () => {
  const A: TenantContext = { householdId: 'hh-a' };
  const row = (id: string, accountId: string, date: string) =>
    ({ id, accountId, date }) as TransactionView;
  const setup = () => {
    const no: string[] = [];
    const repo = {
      pairs: vi.fn(async () => [
        { out: 'o1', into: 'i1' },
        { out: 'o1', into: 'i2' },
      ]),
      debits: vi.fn(async () => [
        debit(),
        debit({ id: 'o1', date: '2026-05-20' }),
      ]),
      cardFiles: vi.fn(async () => [
        file(),
        file({ importJobId: 'x', to: '2026-05-19' }),
      ]),
      cardDays: vi.fn(async () => []),
      dismissed: vi.fn(async () => no),
      dismiss: vi.fn(async (_hh: string, key: string) => void no.push(key)),
      transactions: vi.fn(async (_hh: string, ids: string[]) =>
        [
          row('o1', 'bank', '2026-05-20'),
          row('i1', 'save', '2026-05-20'),
          row('i2', 'save', '2026-05-21'),
          row('pay', 'bank', '2026-05-10'),
        ].filter((r) => ids.includes(r.id)),
      ),
    };
    const markTransfer = vi.fn();
    return {
      repo,
      markTransfer,
      service: new SuggestionsService(
        repo as unknown as SuggestionsRepository,
        { markTransfer } as unknown as LedgerService,
      ),
    };
  };
  const ids = async (s: SuggestionsService) =>
    (await s.list(A)).map((x) => x.id);

  it('lists pairs and settlements, newest first, each row once', async () => {
    const { service, repo } = setup();
    const list = await service.list(A);
    expect(list).toMatchObject([
      {
        id: 'pair:o1:i1',
        kind: 'transfer_pair',
        transactions: [{ id: 'o1' }, { id: 'i1' }],
        counterpartAccountId: 'save',
        chargeCount: null,
      },
      {
        id: 'card:pay:card',
        kind: 'card_settlement',
        transactions: [{ id: 'pay' }],
        counterpartAccountId: 'card',
        chargeCount: 12,
        chargesFrom: '2026-04-02',
      },
    ]);
    // Rows deleted between the two reads are left out.
    repo.transactions.mockResolvedValue([]);
    expect(await service.list(A)).toEqual([]);
  });

  it('accepting marks the transfer; only a current suggestion can be accepted', async () => {
    const { service, markTransfer } = setup();
    await service.accept(A, 'pair:o1:i1');
    expect(markTransfer).toHaveBeenLastCalledWith(A, 'o1', {
      pairWithId: 'i1',
    });
    await service.accept(A, 'card:pay:card');
    expect(markTransfer).toHaveBeenLastCalledWith(A, 'pay', {
      counterpartAccountId: 'card',
    });
    await expect(service.accept(A, 'pair:o1:pay')).rejects.toMatchObject({
      extensions: { code: 'SUGGESTION_NOT_FOUND' },
    });
    expect(markTransfer).toHaveBeenCalledTimes(2);
  });

  it('a dismissed pair is gone for good, and its rows can match something else', async () => {
    const { service, repo } = setup();
    expect(await service.dismiss(A, 'pair:o1:i1')).toBe(true);
    expect(await ids(service)).toEqual(['pair:o1:i2', 'card:pay:card']);
    await service.dismiss(A, 'pair:o1:i1'); // again: nothing to do
    expect(repo.dismiss).toHaveBeenCalledOnce();
    await service.dismiss(A, 'pair:o1:i2');
    // The debit may still be a card payment.
    expect(await ids(service)).toEqual(['card:o1:card', 'card:pay:card']);
    await expect(service.dismiss(A, 'whatever')).rejects.toMatchObject({
      extensions: { code: 'SUGGESTION_NOT_FOUND' },
    });
  });
});
