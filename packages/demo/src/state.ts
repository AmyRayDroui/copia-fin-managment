import {
  CARD,
  demoCategories,
  DEMO_BUDGETS,
  seedAccounts,
  seedDrafts,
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

  readonly accounts: Row[];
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
  /** Domains that keep rows of their own empty them here. */
  readonly onWipe: (() => void)[] = [];
  /** `month|categoryId` -> what someone planned instead of the default. */
  readonly planned = new Map<string, number>();
  readonly defaultBudgets = new Map(DEMO_BUDGETS);
  transactions: Tx[];
  /** Purchases from the connected app, waiting for the bank. */
  drafts: Tx[];
  readonly links: Row[];

  constructor(
    readonly now: Date,
    readonly stepMs: number,
  ) {
    this.transactions = seedTransactions(now);
    this.accounts = seedAccounts(now);
    this.drafts = seedDrafts(now);
    this.links = [
      {
        id: 'demo-link-chores',
        host: 'chores.example.com',
        draftAccountId: CARD,
        createdAt: new Date(now.getTime() - 40 * 86_400_000).toISOString(),
        failing: false,
      },
    ];
  }

  nextId(kind: string) {
    return `demo-${kind}-${++this.seq}`;
  }

  /** A household that was just created: the built-in categories and nothing else. */
  wipe() {
    this.transactions = [];
    this.drafts = [];
    for (const rows of [this.accounts, this.rules, this.jobs, this.links])
      rows.length = 0;
    this.categories.splice(0, this.categories.length, ...demoCategories());
    for (const kept of [this.dismissed, this.planned, this.defaultBudgets])
      kept.clear();
    this.onWipe.forEach((empty) => empty());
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
