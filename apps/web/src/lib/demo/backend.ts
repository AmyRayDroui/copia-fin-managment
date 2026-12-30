// DEV/TEST ONLY (README "Demo mode"). An in-memory stand-in for the API behind the demo link: the
// operations of the ledger, import, settings and household pages, with state that survives for the
// life of the page, and the three subscriptions. FAKE data only (SPEC §13).
import { recentMonths } from '../format';
import type { UploadFn } from '../../features/ingestion/lib/upload';
import { DEMO_CATEGORIES, seeded } from './fixtures';

type Row = Record<string, unknown> & { id: string };
type Listener = (payload: Record<string, unknown>) => void;

export const SUBSCRIPTION_FIELDS: Record<string, string> = {
  ImportProgress: 'importProgress',
  TransactionsChanged: 'transactionsChanged',
  SummaryChanged: 'summaryChanged',
};

const MERCHANTS = [
  ['Demo Market', 'groceries', 80, 420],
  ['שופרסל דמו', 'groceries', 60, 380],
  ['Demo Cafe', 'dining', 18, 140],
  ['קפה דמו', 'dining', 15, 90],
  ['Fuel Station Demo', 'transport', 120, 320],
  ['Demo Pharmacy', 'health', 25, 210],
  ['Streaming Demo', 'entertainment', 30, 70],
  ['Power Co Demo', 'utilities', 180, 420],
  ['Fashion Demo', 'shopping', 90, 480],
  ['Mystery Charge', null, 10, 90],
] as const;

const cents = (n: number) => Math.round(n * 100) / 100;
const day = (month: string, d: number) =>
  `${month}-${String(d).padStart(2, '0')}`;

function seedTransactions(now: Date): Row[] {
  const rows: Row[] = [];
  const months = recentMonths(now, 12);
  months.forEach((month, mi) => {
    const rand = seeded(mi + 7);
    // Nothing dated after today in the current month.
    const lastDay = mi === months.length - 1 ? Math.max(2, now.getDate()) : 28;
    rows.push({
      id: `demo-tx-${month}-salary`,
      accountId: 'demo-acc-checking',
      date: day(month, 1),
      description: 'Salary - Demo Ltd',
      merchant: null,
      note: null,
      amount: cents(18400 + rand() * 600),
      currency: 'ILS',
      categoryId: 'demo-cat-salary',
      importJobId: null,
    });
    for (let k = 0; k < 11; k++) {
      const [description, key, lo, hi] =
        MERCHANTS[Math.floor(rand() * MERCHANTS.length)]!;
      rows.push({
        id: `demo-tx-${month}-${k}`,
        accountId: k % 3 === 0 ? 'demo-acc-checking' : 'demo-acc-card',
        date: day(month, 2 + Math.floor(rand() * (lastDay - 1))),
        description,
        merchant: null,
        note: null,
        amount: -cents(lo + rand() * (hi - lo)),
        currency: 'ILS',
        categoryId: key ? `demo-cat-${key}` : null,
        importJobId: null,
      });
    }
  });
  return sortRows(rows);
}

const sortRows = (rows: Row[]) =>
  rows.sort(
    (a, b) =>
      String(b['date']).localeCompare(String(a['date'])) ||
      b.id.localeCompare(a.id),
  );

interface Filter {
  from?: string;
  to?: string;
  accountId?: string;
  categoryId?: string;
  text?: string;
}

function matches(row: Row, f: Filter): boolean {
  const date = String(row['date']);
  if (f.from && date < f.from) return false;
  if (f.to && date > f.to) return false;
  if (f.accountId && row['accountId'] !== f.accountId) return false;
  if (f.categoryId && row['categoryId'] !== f.categoryId) return false;
  const text = f.text?.trim().toLowerCase();
  return !text || String(row['description']).toLowerCase().includes(text);
}

/** Rows of a CSV import: `date,description,amount` after a header; anything else is a row error. */
export function parseCsv(text: string) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  const rows: { date: string; description: string; amount: number }[] = [];
  const errors: { row: number; code: string }[] = [];
  lines.slice(1).forEach((line, i) => {
    const [date = '', description = '', amount = ''] = line
      .split(',')
      .map((c) => c.trim());
    const row = i + 2;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
      errors.push({ row, code: 'ROW_INVALID_DATE' });
    else if (description === '')
      errors.push({ row, code: 'ROW_MISSING_DESCRIPTION' });
    else if (amount === '' || !Number.isFinite(Number(amount)))
      errors.push({ row, code: 'ROW_INVALID_AMOUNT' });
    else rows.push({ date, description, amount: Number(amount) });
  });
  return { rows, errors };
}

export interface DemoBackendOptions {
  now?: Date;
  /** Delay between the simulated import's events. */
  stepMs?: number;
}

export function createDemoBackend({
  now = new Date(),
  stepMs = 400,
}: DemoBackendOptions = {}) {
  let seq = 0;
  const nextId = (p: string) => `demo-${p}-${++seq}`;

  const accounts: Row[] = [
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
  const categories: Row[] = DEMO_CATEGORIES.map((c) => ({ ...c }));
  const rules: Row[] = [
    {
      id: 'demo-rule-seed',
      match: 'contains',
      pattern: 'cafe',
      categoryId: 'demo-cat-dining',
      priority: 10,
    },
  ];
  const planned = new Map<string, number>();
  const me = {
    id: 'demo-user',
    locale: 'en',
    displayName: null as string | null,
  };
  const households: { id: string; members: Row[] }[] = [
    {
      id: 'demo-household',
      members: [
        {
          id: 'demo-member-dana',
          userId: me.id,
          role: 'owner',
          displayName: null,
        },
        {
          id: 'demo-member-noa',
          userId: 'demo-user-2',
          role: 'member',
          displayName: 'Noa',
        },
      ],
    },
  ];
  let activeHousehold = 'demo-household';
  const current = () =>
    households.find((h) => h.id === activeHousehold) ?? households.at(-1)!;
  let transactions = seedTransactions(now);
  const jobs: Row[] = [];
  const listeners = new Map<string, Set<Listener>>();

  const emit = (op: string, payload: Record<string, unknown>) =>
    listeners.get(op)?.forEach((l) => l({ ...payload }));
  const tx = (name: string, row: Record<string, unknown>) => ({
    __typename: name,
    ...row,
  });
  const household = (h: { id: string; members: Row[] }) =>
    tx('Household', { id: h.id, members: typed('Member', h.members) });
  const typed = (name: string, rows: Row[]) => rows.map((r) => tx(name, r));
  const find = (rows: Row[], id: unknown) => {
    const row = rows.find((r) => r.id === id);
    if (!row) throw new Error(`Demo: unknown id ${String(id)}`);
    return row;
  };
  const input = (v: Record<string, unknown>) =>
    v['input'] as Record<string, unknown>;
  const drop = (rows: Row[], id: unknown) => {
    rows.splice(rows.indexOf(find(rows, id)), 1);
    return true;
  };

  const checkCurrency = (currency: unknown) => {
    const household = accounts[0]?.['currency'];
    if (household && (currency ?? household) !== household)
      throw Object.assign(new Error('CURRENCY_MISMATCH'), {
        code: 'CURRENCY_MISMATCH',
      });
  };

  const touched = () => {
    emit('TransactionsChanged', {
      __typename: 'TransactionsChanged',
      count: 1,
    });
    emit('SummaryChanged', { __typename: 'SummaryChanged', changed: true });
  };

  function finish(job: Row, file: string) {
    const { rows, errors } = parseCsv(file);
    const known = new Set(
      transactions.map(
        (t) =>
          `${t['accountId']}|${t['date']}|${t['description']}|${t['amount']}`,
      ),
    );
    let inserted = 0;
    let duplicates = 0;
    for (const r of rows) {
      const key = `${job['accountId']}|${r.date}|${r.description}|${r.amount}`;
      if (known.has(key)) duplicates++;
      else {
        known.add(key);
        inserted++;
        transactions.push({
          id: nextId('tx'),
          accountId: job['accountId'],
          date: r.date,
          description: r.description,
          merchant: null,
          note: null,
          amount: r.amount,
          currency: 'ILS',
          categoryId: null,
          importJobId: job.id,
        });
      }
    }
    sortRows(transactions);
    Object.assign(job, {
      status: 'completed',
      total: rows.length + errors.length,
      inserted,
      duplicates,
      failed: errors.length,
      errors,
      finishedAt: new Date().toISOString(),
    });
    emit('ImportProgress', {
      __typename: 'ImportProgress',
      importJobId: job.id,
      event: 'completed',
      total: job['total'],
      inserted,
      duplicates,
      failed: errors.length,
      error: null,
    });
    touched();
  }

  const upload: UploadFn = async ({ file, accountId, source }) => {
    const text = await file.text();
    const job: Row = {
      id: nextId('job'),
      accountId,
      source: source || null,
      status: 'queued',
      total: 0,
      inserted: 0,
      duplicates: 0,
      failed: 0,
      errors: [],
      error: null,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      rolledBack: false,
    };
    jobs.unshift(job);
    const progress = (event: string, extra = {}) =>
      emit('ImportProgress', {
        __typename: 'ImportProgress',
        importJobId: job.id,
        event,
        total: null,
        inserted: null,
        duplicates: null,
        failed: null,
        error: null,
        ...extra,
      });
    setTimeout(() => {
      Object.assign(job, {
        status: 'processing',
        startedAt: new Date().toISOString(),
      });
      progress('started');
    }, stepMs);
    setTimeout(() => {
      const total = Math.max(2, parseCsv(text).rows.length);
      Object.assign(job, { total, inserted: Math.floor(total / 2) });
      progress('progress', {
        total,
        inserted: job['inserted'],
        duplicates: 0,
        failed: 0,
      });
    }, stepMs * 2);
    setTimeout(() => finish(job, text), stepMs * 3);
    return { id: job.id };
  };

  const budgetRow = (month: string, row: Record<string, unknown>) => {
    const key = `${month}|${row['categoryId']}`;
    const p = planned.get(key) ?? Number(row['planned']);
    return { ...row, planned: p, remaining: cents(p - Number(row['actual'])) };
  };

  /** Answers an operation from the in-memory state; `undefined` = not one of these. */
  function resolve(
    op: string | undefined,
    v: Record<string, unknown>,
    fallback: (
      op: string | undefined,
      v: Record<string, unknown>,
    ) => Record<string, unknown> | undefined,
  ): Record<string, unknown> | undefined {
    switch (op) {
      case 'Transactions': {
        const filter = (v['filter'] ?? {}) as Filter;
        const first = Number(v['first'] ?? 50);
        const all = transactions.filter((r) => matches(r, filter));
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
              node: tx('Transaction', node),
            })),
            pageInfo: {
              __typename: 'PageInfo',
              endCursor: page.at(-1)?.id ?? null,
              hasNextPage: start + first < all.length,
            },
          },
        };
      }
      case 'UpdateTransaction': {
        const row = find(transactions, v['id']);
        const patch = input(v);
        if ('categoryId' in patch) row['categoryId'] = patch['categoryId'];
        return { updateTransaction: tx('Transaction', row) };
      }
      case 'BulkCategorize': {
        const ids = v['ids'] as string[];
        for (const id of ids)
          find(transactions, id)['categoryId'] = v['categoryId'] ?? null;
        return { bulkCategorize: ids.length };
      }
      case 'Accounts':
        return { accounts: typed('Account', accounts) };
      case 'CreateAccount': {
        const a = { id: nextId('acc'), importSource: null, ...input(v) };
        checkCurrency(input(v)['currency']);
        accounts.push(a);
        return { createAccount: tx('Account', a) };
      }
      case 'UpdateAccount': {
        checkCurrency(input(v)['currency']);
        const a = Object.assign(find(accounts, v['id']), input(v));
        return { updateAccount: tx('Account', a) };
      }
      case 'DeleteAccount':
        if (transactions.some((t) => t['accountId'] === v['id']))
          throw Object.assign(new Error('ACCOUNT_IN_USE'), {
            code: 'ACCOUNT_IN_USE',
          });
        return { deleteAccount: drop(accounts, v['id']) };
      case 'Categories':
        return { categories: typed('Category', categories) };
      case 'CreateCategory': {
        const c = {
          id: nextId('cat'),
          systemKey: null,
          parentId: null,
          ...input(v),
        };
        categories.push(c);
        return { createCategory: tx('Category', c) };
      }
      case 'UpdateCategory': {
        const c = find(categories, v['id']);
        if (c['systemKey'])
          throw Object.assign(new Error('CATEGORY_SYSTEM_LOCKED'), {
            code: 'CATEGORY_SYSTEM_LOCKED',
          });
        return { updateCategory: tx('Category', Object.assign(c, input(v))) };
      }
      case 'DeleteCategory': {
        if (find(categories, v['id'])['systemKey'])
          throw Object.assign(new Error('CATEGORY_SYSTEM_LOCKED'), {
            code: 'CATEGORY_SYSTEM_LOCKED',
          });
        for (const t of transactions)
          if (t['categoryId'] === v['id']) t['categoryId'] = null;
        for (const r of rules.filter((x) => x['categoryId'] === v['id']))
          drop(rules, r.id);
        touched();
        return { deleteCategory: drop(categories, v['id']) };
      }
      case 'Rules':
        return { rules: typed('Rule', rules) };
      case 'CreateRule': {
        const r = { id: nextId('rule'), ...input(v) };
        rules.push(r);
        return { createRule: tx('Rule', r) };
      }
      case 'UpdateRule':
        return {
          updateRule: tx('Rule', Object.assign(find(rules, v['id']), input(v))),
        };
      case 'DeleteRule':
        return { deleteRule: drop(rules, v['id']) };
      case 'Budgets': {
        const base = fallback(op, v) as { budgets: Record<string, unknown>[] };
        const month = String(v['month']);
        return {
          budgets: base.budgets.map((b) =>
            tx('BudgetLine', budgetRow(month, b)),
          ),
        };
      }
      case 'SetBudget': {
        const {
          categoryId,
          month,
          planned: p,
        } = input(v) as {
          categoryId: string;
          month: string;
          planned: number;
        };
        planned.set(`${month}|${categoryId}`, p);
        return fallback(op, v);
      }
      case 'ImportJobs':
        return { importJobs: typed('ImportJob', jobs) };
      case 'RollbackImport': {
        const job = find(jobs, v['id']);
        job['rolledBack'] = true;
        transactions = transactions.filter((t) => t['importJobId'] !== job.id);
        touched();
        return { rollbackImport: tx('ImportJob', job) };
      }
      case 'Household':
        return { household: household(current()) };
      case 'MyHouseholds':
        return {
          household: household(current()),
          me: tx('User', me),
          myHouseholds: households.map(household),
        };
      case 'SwitchHousehold':
        activeHousehold = String(v['id']);
        touched();
        return { switchHousehold: household(current()) };
      case 'UpdateDisplayName': {
        me.displayName = String(v['displayName']).trim() || null;
        for (const h of households)
          for (const m of h.members)
            if (m.userId === me.id) m.displayName = me.displayName;
        return { updateDisplayName: tx('User', me) };
      }
      case 'MakeOwner':
        find(current().members, v['memberId'])['role'] = 'owner';
        return { makeOwner: household(current()) };
      case 'RemoveMember':
        drop(current().members, v['memberId']);
        return { removeMember: household(current()) };
      case 'LeaveHousehold': {
        const h = current();
        if (!h.members.some((m) => m.role === 'owner' && m['userId'] !== me.id))
          throw Object.assign(new Error('LAST_OWNER'), { code: 'LAST_OWNER' });
        households.splice(households.indexOf(h), 1);
        return { leaveHousehold: true };
      }
      case 'InviteMember':
        return {
          inviteMember: {
            __typename: 'Invite',
            token: `demo-invite-${++seq}`,
            expiresAt: new Date(now.getTime() + 7 * 86_400_000).toISOString(),
          },
        };
      case 'AcceptInvite': {
        // The demo has one data set, so only the household around it changes.
        const member = (id: string, name: string | null, role: string) => ({
          id: nextId('member'),
          userId: id,
          role,
          displayName: name,
        });
        const joined = {
          id: nextId('household'),
          members: [
            member('demo-user-3', 'Gil', 'owner'),
            member(me.id, me.displayName, 'member'),
          ],
        };
        households.push(joined);
        activeHousehold = joined.id;
        return { acceptInvite: household(joined) };
      }
      default:
        return fallback(op, v);
    }
  }

  function subscribe(op: string, listener: Listener) {
    const set = listeners.get(op) ?? listeners.set(op, new Set()).get(op)!;
    set.add(listener);
    return () => set.delete(listener);
  }

  return { resolve, subscribe, upload, emit };
}

export type DemoBackend = ReturnType<typeof createDemoBackend>;
