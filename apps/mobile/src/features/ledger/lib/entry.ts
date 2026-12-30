import type { CreateTransactionMutationVariables } from '@hl/ledger/client';

export const KEYS = [
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '.',
  '0',
  'erase',
] as const;
export type Key = (typeof KEYS)[number];

/** What a key does to the typed amount: at most 9 digits and 2 decimals, never a leading zero. */
export function press(text: string, key: Key): string {
  if (key === 'erase') return text.slice(0, -1);
  const next =
    key === '.' ? `${text || '0'}.` : text === '0' ? key : text + key;
  return /^\d{1,9}(\.\d{0,2})?$/.test(next) ? next : text;
}

export interface Entry {
  amount: string;
  direction: 'out' | 'in';
  accountId: string;
  date: string;
  description: string;
  categoryId: string | null;
}

/** The form -> what the API takes; `undefined` while there is no amount or account yet. */
export function toInput(
  e: Entry,
  categoryName: string,
): CreateTransactionMutationVariables['input'] | undefined {
  const amount = Number(e.amount);
  if (!amount || !e.accountId) return undefined;
  return {
    accountId: e.accountId,
    date: e.date,
    amount: e.direction === 'out' ? -amount : amount,
    description: e.description.trim() || categoryName,
    categoryId: e.categoryId,
  };
}

/** `YYYY-MM-DD` moved by whole days. */
export const shiftDay = (day: string, days: number): string =>
  new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
