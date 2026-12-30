import type { TransactionRowFragment } from '@hl/ledger/client';
import { describe, expect, it } from 'vitest';
import { transferOptions } from './transfer';

const row = (id: string, accountId: string) =>
  ({
    id,
    accountId,
    date: '2026-12-10',
    description: `Row ${id}`,
  }) as TransactionRowFragment;

describe('transferOptions', () => {
  it('lists matching rows, then the other accounts, then "not listed"', () => {
    const accounts = [
      { id: 'bank', name: 'Bank' },
      { id: 'card', name: 'Card' },
    ];
    const options = transferOptions(
      row('1', 'bank'),
      [row('2', 'card'), row('3', 'gone')],
      accounts,
      { day: (d) => d.slice(8), unknown: 'Not listed' },
    );
    expect(options.map((o) => [o.label, o.value])).toEqual([
      ['Row 2 · 10 · Card', { pairWithId: '2' }],
      ['Row 3 · 10 · ', { pairWithId: '3' }],
      ['Card', { counterpartAccountId: 'card' }],
      ['Not listed', {}],
    ]);
  });
});
