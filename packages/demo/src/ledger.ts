import { round2 } from '@hl/money';
import { newTx, sortTxs, type Tx } from './seed.js';
import {
  drop,
  fail,
  find,
  input,
  typed,
  typedAll,
  type DemoState,
  type Operations,
} from './state.js';

export interface Filter {
  from?: string;
  to?: string;
  accountId?: string;
  categoryId?: string;
  text?: string;
  kind?: string;
}

export function matches(row: Tx, f: Filter): boolean {
  if (f.from && row.date < f.from) return false;
  if (f.to && row.date > f.to) return false;
  if (f.accountId && row.accountId !== f.accountId) return false;
  if (f.categoryId && row.categoryId !== f.categoryId) return false;
  if (f.kind && row.kind !== f.kind) return false;
  const text = f.text?.trim().toLowerCase();
  return !text || row.description.toLowerCase().includes(text);
}

function manual(s: DemoState, id: unknown): Tx {
  const row = find(s.transactions, id);
  if (row.origin !== 'manual') throw fail('TRANSACTION_IMPORTED');
  return row;
}

const tx = (row: Tx) => typed('Transaction', row);
const daysApart = (a: Tx, b: Tx) =>
  Math.abs(Date.parse(a.date) - Date.parse(b.date)) / 86_400_000;
const REGULAR = {
  kind: 'regular',
  counterpartAccountId: null,
  transferPairId: null,
};

export const ledgerOperations = (s: DemoState): Operations => ({
  Transactions: (v) => {
    const filter = (v['filter'] ?? {}) as Filter;
    const first = Number(v['first'] ?? 50);
    const all = s.transactions.filter((r) => matches(r, filter));
    const start = v['after']
      ? all.findIndex((r) => r.id === v['after']) + 1
      : 0;
    const page = all.slice(start, start + first);
    return {
      transactions: {
        __typename: 'TransactionConnection',
        edges: page.map((node) => ({
          __typename: 'TransactionEdge',
          cursor: node.id,
          node: tx(node),
        })),
        pageInfo: {
          __typename: 'PageInfo',
          endCursor: page.at(-1)?.id ?? null,
          hasNextPage: start + first < all.length,
        },
      },
    };
  },
  Drafts: () => ({ drafts: s.drafts.map(tx) }),
  ConfirmDraft: (v) => {
    const row = find(s.drafts, v['id']);
    drop(s.drafts, row.id);
    row.origin = 'manual';
    row.description ||= String(v['description'] ?? '');
    s.transactions.push(row);
    sortTxs(s.transactions);
    s.touched();
    return { confirmDraft: tx(row) };
  },
  UpdateTransaction: (v) => {
    const row = find([...s.transactions, ...s.drafts], v['id']);
    const patch = input(v);
    if ('categoryId' in patch)
      row.categoryId = patch['categoryId'] as string | null;
    s.touched();
    return { updateTransaction: tx(row) };
  },
  BulkCategorize: (v) => {
    const ids = v['ids'] as string[];
    for (const id of ids)
      find(s.transactions, id).categoryId =
        (v['categoryId'] as string | null | undefined) ?? null;
    s.touched();
    return { bulkCategorize: ids.length };
  },
  CreateTransaction: (v) => {
    const row = newTx({
      ...(input(v) as Pick<
        Tx,
        'accountId' | 'date' | 'description' | 'amount'
      >),
      id: s.nextId('tx'),
      origin: 'manual',
    });
    addTransactions(s, [row]);
    s.touched();
    return { createTransaction: tx(row) };
  },
  UpdateManualTransaction: (v) => {
    const row = manual(s, v['id']);
    const patch = input(v) as Partial<Tx>;
    if (
      row.transferPairId &&
      (['accountId', 'amount'] as const).some(
        (k) => patch[k] !== undefined && patch[k] !== row[k],
      )
    )
      throw fail('TRANSACTION_PAIRED');
    Object.assign(row, patch);
    sortTxs(s.transactions);
    s.touched();
    return { updateManualTransaction: tx(row) };
  },
  DeleteTransaction: (v) => {
    if (s.drafts.some((d) => d.id === v['id'])) drop(s.drafts, v['id']);
    else {
      const { id } = manual(s, v['id']);
      remove(s, (t) => t.id === id);
    }
    s.touched();
    return { deleteTransaction: true };
  },
  TransferCandidates: (v) => {
    const row = find(s.transactions, v['id']);
    return {
      transferCandidates: s.transactions
        .filter(
          (t) =>
            t.accountId !== row.accountId &&
            t.amount === -row.amount &&
            !t.transferPairId &&
            daysApart(t, row) <= 10,
        )
        .sort((a, b) => daysApart(a, row) - daysApart(b, row))
        .map(tx),
    };
  },
  MarkTransfer: (v) => {
    const row = find(s.transactions, v['id']);
    const other = v['pairWithId']
      ? find(s.transactions, v['pairWithId'])
      : null;
    if (row.transferPairId || other?.transferPairId)
      throw fail('TRANSFER_ALREADY_PAIRED');
    const counterpart =
      other?.accountId ??
      (v['counterpartAccountId'] as string | undefined) ??
      null;
    if (counterpart === row.accountId) throw fail('INVALID_TRANSFER');
    const pair = {
      kind: 'transfer',
      transferPairId: other && s.nextId('pair'),
    };
    Object.assign(row, { ...pair, counterpartAccountId: counterpart });
    if (other)
      Object.assign(other, { ...pair, counterpartAccountId: row.accountId });
    s.touched();
    return { markTransfer: tx(row) };
  },
  UnmarkTransfer: (v) => {
    const row = find(s.transactions, v['id']);
    const pair = row.transferPairId;
    for (const t of s.transactions)
      if (t === row || (pair && t.transferPairId === pair))
        Object.assign(t, REGULAR);
    s.touched();
    return { unmarkTransfer: tx(row) };
  },

  Categories: () => ({ categories: typedAll('Category', s.categories) }),
  CreateCategory: (v) => {
    const c = {
      id: s.nextId('cat'),
      systemKey: null,
      parentId: null,
      ...input(v),
    };
    s.categories.push(c);
    return { createCategory: typed('Category', c) };
  },
  UpdateCategory: (v) => {
    const c = find(s.categories, v['id']);
    if (c['systemKey']) throw fail('CATEGORY_SYSTEM_LOCKED');
    return { updateCategory: typed('Category', Object.assign(c, input(v))) };
  },
  DeleteCategory: (v) => {
    const { id } = find(s.categories, v['id']);
    if (find(s.categories, id)['systemKey'])
      throw fail('CATEGORY_SYSTEM_LOCKED');
    for (const t of s.transactions)
      if (t.categoryId === id) t.categoryId = null;
    for (const r of s.rules.filter((x) => x['categoryId'] === id))
      drop(s.rules, r.id);
    s.touched();
    return { deleteCategory: drop(s.categories, id) };
  },
});

/** The other side of a removed pair stays a transfer, without one. */
export function remove(s: DemoState, gone: (t: Tx) => boolean) {
  const pairs = new Set(
    s.transactions
      .filter(gone)
      .map((t) => t.transferPairId)
      .filter(Boolean),
  );
  s.transactions = s.transactions.filter((t) => !gone(t));
  for (const t of s.transactions)
    if (pairs.has(t.transferPairId)) t.transferPairId = null;
}

export function addTransactions(s: DemoState, rows: Tx[]) {
  s.transactions.push(...rows.map((r) => ({ ...r, amount: round2(r.amount) })));
  sortTxs(s.transactions);
}
