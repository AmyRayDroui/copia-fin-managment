import {
  demoCategories,
  DEMO_BUDGETS,
  seedTransactions,
  type Tx,
} from './seed.js';

export type Row = Record<string, unknown> & { id: string };
export type Vars = Record<string, unknown>;
export type Result = Record<string, unknown>;
/** One entry per GraphQL operation name. */
export type Operations = Record<string, (v: Vars) => Result>;
export type Listener = (payload: Record<string, unknown>) => void;

/** An API-style error, so the UI's code -> message mapping is exercised too. */
export const fail = (code: string) => Object.assign(new Error(code), { code });

export const typed = (name: string, row: object): Result => ({
  __typename: name,
  ...row,
});
export const typedAll = (name: string, rows: readonly object[]) =>
  rows.map((r) => typed(name, r));
export const input = (v: Vars) => v['input'] as Record<string, unknown>;

export function find<T extends { id: string }>(
  rows: readonly T[],
  id: unknown,
): T {
  const row = rows.find((r) => r.id === id);
  if (!row) throw new Error(`Demo: unknown id ${String(id)}`);
  return row;
}
export function drop<T extends { id: string }>(rows: T[], id: unknown): true {
  rows.splice(rows.indexOf(find(rows, id)), 1);
  return true;
}

/** Everything the fake API remembers, for the life of the page. */
export class DemoState {
  private seq = 0;
  private readonly listeners = new Map<string, Set<Listener>>();

  readonly accounts: Row[] = [
    {
      id: 'demo-acc-checking',
      name: 'Demo Checking',
      type: 'bank',
      currency: 'ILS',
      importSource: null,
    },
    {
      id: 'demo-acc-card',
      name: 'Demo Credit Card',
      type: 'card',
      currency: 'ILS',
      importSource: 'max',
    },
  ];
  readonly categories: Row[] = demoCategories();
  readonly rules: Row[] = [
    {
      id: 'demo-rule-seed',
      match: 'contains',
      pattern: 'cafe',
      categoryId: 'demo-cat-dining',
      transferAccountId: null,
      priority: 10,
    },
  ];
  readonly jobs: Row[] = [];
  readonly dismissed = new Set<string>();
  /** `month|categoryId` -> what someone planned instead of the default. */
  readonly planned = new Map<string, number>();
  readonly defaultBudgets = new Map(DEMO_BUDGETS);
  transactions: Tx[];

  constructor(
    readonly now: Date,
    readonly stepMs: number,
  ) {
    this.transactions = seedTransactions(now);
  }

  nextId(kind: string) {
    return `demo-${kind}-${++this.seq}`;
  }

  subscribe(op: string, listener: Listener) {
    const set =
      this.listeners.get(op) ?? this.listeners.set(op, new Set()).get(op)!;
    set.add(listener);
    return () => set.delete(listener);
  }

  emit(op: string, payload: Record<string, unknown>) {
    this.listeners.get(op)?.forEach((l) => l({ ...payload }));
  }

  /** What the real API does after a write: tell every subscribed client (once the reply is out). */
  touched() {
    queueMicrotask(() => {
      this.emit('TransactionsChanged', {
        __typename: 'TransactionsChanged',
        count: 1,
      });
      this.emit('SummaryChanged', {
        __typename: 'SummaryChanged',
        changed: true,
      });
      this.emit('BillsChanged', { changed: true });
    });
  }
}
