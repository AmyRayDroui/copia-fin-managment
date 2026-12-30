import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoBackend } from './backend.js';
import { parseCsv } from './imports.js';
import { DEMO_MONTHS, seeded } from './seed.js';

// Responses are plain JSON the tests poke at; typing every shape would be noise.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const NOW = new Date(2026, 11, 16);
const make = () => createDemoBackend({ now: NOW, stepMs: 10 });
const call = (
  b: ReturnType<typeof make>,
  op: string,
  v: Record<string, unknown> = {},
) => b.resolve(op, v) as Record<string, Any>;

type Conn = {
  transactions: {
    edges: { cursor: string; node: Record<string, Any> }[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  };
};
const page = (b: ReturnType<typeof make>, v: Record<string, unknown> = {}) =>
  call(b, 'Transactions', v) as Conn;

describe('demo backend: net worth and goals', () => {
  const balances = (b: ReturnType<typeof make>, on = '2026-12-31') =>
    call(b, 'AccountBalances', { on })['accountBalances'];
  const months = { fromMonth: '2026-01', toMonth: '2026-12' };

  it('works the balances out from the rows, and the history from those', () => {
    const b = make();
    const [checking, card] = balances(b);
    const last = call(b, 'NetWorth', months)['netWorth'].at(-1);
    expect(card.balance).toBeLessThan(0); // owed
    expect(last.assets).toBeCloseTo(checking.balance + 1_890_000 + 48_500, 2);
    expect(last.debts).toBeCloseTo(1_042_000 - card.balance, 2);
    call(b, 'CreateTransaction', {
      input: {
        accountId: checking.accountId,
        date: '2026-12-10',
        amount: -100,
        description: 'x',
      },
    });
    expect(balances(b)[0].balance).toBeCloseTo(checking.balance - 100, 2);
    // An unmarked card payment was never taken off the card; marking it does.
    const [s] = call(b, 'Suggestions')['suggestions'];
    call(b, 'AcceptSuggestion', { id: s.id });
    expect(balances(b)[1].balance).toBeGreaterThan(card.balance);
  });

  it('compares with the bank, and forgets with the opening balance', () => {
    const b = make();
    const [{ accountId, balance }] = balances(b, '2026-12-05');
    const check = { accountId, date: '2026-12-05', balance: balance + 7 };
    expect(call(b, 'CheckBalance', check)['checkBalance'].difference).toBe(7);
    expect(balances(b)[0].lastCheck).toMatchObject({ difference: 7 });
    call(b, 'SetOpeningBalance', { accountId });
    expect(balances(b)[0]).toMatchObject({ balance: null, lastCheck: null });
    expect(() => call(b, 'CheckBalance', check)).toThrow('NO_OPENING_BALANCE');
  });

  it('values, closes and deletes a holding; a goal that followed it goes on alone', () => {
    const b = make();
    const first = { date: '2026-12-01', value: 500 };
    const { id } = call(b, 'CreateHolding', {
      input: { kind: 'vehicle', name: 'Car' },
      first,
    })['createHolding'];
    const later = { date: '2026-12-10', value: 450 };
    const valued = call(b, 'RecordValuation', {
      holdingId: id,
      valuation: later,
    })['recordValuation'];
    expect(valued.valuations).toMatchObject([later, first]);
    call(b, 'UpdateHolding', { id, input: { kind: 'vehicle', name: 'Van' } });
    const goal = call(b, 'CreateGoal', {
      input: { name: 'G', target: 1000, linkedHoldingId: id },
    })['createGoal'];
    expect(goal).toMatchObject({ saved: 450, neededPerMonth: null });
    call(b, 'DeleteValuation', { holdingId: id, date: later.date });
    const goalNow = () =>
      call(b, 'Goals')['goals'].find((g: Any) => g.id === goal.id);
    expect(goalNow().saved).toBe(500);
    call(b, 'CloseHolding', { id, on: '2026-12-15' });
    expect(goalNow().saved).toBeNull();
    call(b, 'CloseHolding', { id });
    call(b, 'DeleteHolding', { id });
    expect(goalNow()).toMatchObject({ saved: 0, linkedHoldingId: null });
    expect(
      call(b, 'Holdings')['holdings'].some((h: Any) => h.name === 'Van'),
    ).toBe(false);
  });

  it('adds to a goal, takes back, follows an account, and deletes it', () => {
    const b = make();
    const [fund, trip] = call(b, 'Goals')['goals'];
    expect(fund).toMatchObject({ saved: 48_500, neededPerMonth: 1150 });
    expect(trip).toMatchObject({ saved: 7000, neededPerMonth: 1000 });
    const added = call(b, 'AddContribution', {
      goalId: trip.id,
      date: '2026-12-16',
      amount: 7000,
    })['addContribution'];
    expect(added).toMatchObject({ saved: 14_000, neededPerMonth: 0 });
    const { id } = added.contributions[0];
    const back = call(b, 'DeleteContribution', { id })['deleteContribution'];
    expect(back.saved).toBe(7000);
    expect(() => call(b, 'DeleteContribution', { id })).toThrow();
    const [checking] = balances(b);
    const followed = call(b, 'UpdateGoal', {
      id: trip.id,
      input: {
        name: 'T',
        target: 14_000,
        linkedAccountId: checking.accountId,
      },
    })['updateGoal'];
    expect(followed.saved).toBe(checking.balance);
    call(b, 'DeleteGoal', { id: trip.id });
    expect(call(b, 'Goals')['goals']).toHaveLength(1);
  });
});

describe('demo backend: transactions', () => {
  it('pages by cursor, newest first, with no repeats', () => {
    const b = make();
    const first = page(b, { first: 40 }).transactions;
    expect(first.edges).toHaveLength(40);
    expect(first.pageInfo.hasNextPage).toBe(true);
    const dates = first.edges.map((e) => e.node['date'] as string);
    expect([...dates].sort().reverse()).toEqual(dates);
    const second = page(b, {
      first: 40,
      after: first.pageInfo.endCursor,
    }).transactions;
    const ids = new Set(
      [...first.edges, ...second.edges].map((e) => e.node['id']),
    );
    expect(ids.size).toBe(80);
    let after = second.pageInfo.endCursor;
    let guard = 0;
    while (
      page(b, { first: 40, after }).transactions.pageInfo.hasNextPage &&
      guard++ < 30
    )
      after = page(b, { first: 40, after }).transactions.pageInfo.endCursor;
    expect(guard).toBeLessThan(30);
  });

  it('filters by date range, account, category and text', () => {
    const b = make();
    const all = (filter: object) =>
      page(b, { filter, first: 500 }).transactions.edges.map((e) => e.node);
    const total = all({}).length;
    expect(total).toBeGreaterThan(100);
    const range = all({ from: '2026-11-01', to: '2026-11-30' });
    expect(range.length).toBeGreaterThan(0);
    expect(range.every((r) => r['date'].startsWith('2026-11'))).toBe(true);
    expect(
      all({ accountId: 'demo-acc-card' }).every(
        (r) => r['accountId'] === 'demo-acc-card',
      ),
    ).toBe(true);
    expect(all({ categoryId: 'demo-cat-salary' }).length).toBe(DEMO_MONTHS);
    expect(all({ text: 'SALARY' }).length).toBe(DEMO_MONTHS);
    expect(all({ text: 'no such merchant' })).toEqual([]);
  });

  it('categorises one and many, and the change sticks', () => {
    const b = make();
    const id = page(b, { first: 1 }).transactions.edges[0]!.node['id'];
    const one = call(b, 'UpdateTransaction', {
      id,
      input: { categoryId: 'demo-cat-health' },
    });
    expect(one['updateTransaction']['categoryId']).toBe('demo-cat-health');
    expect(
      call(b, 'BulkCategorize', { ids: [id], categoryId: null })[
        'bulkCategorize'
      ],
    ).toBe(1);
    expect(
      page(b, { first: 1 }).transactions.edges[0]!.node['categoryId'],
    ).toBeNull();
    expect(() =>
      call(b, 'UpdateTransaction', { id: 'nope', input: {} }),
    ).toThrow();
  });
});

describe('demo backend: totals and transfers', () => {
  const cents = (n: number) => Math.round(n * 100);
  const summary = (b: ReturnType<typeof make>, month: string) =>
    call(b, 'MonthSummary', { month })['monthSummary'];

  it('is the same on every load, differs per month, and nothing is dated after today', () => {
    expect(summary(make(), '2026-05')).toEqual(summary(make(), '2026-05'));
    expect(summary(make(), '2026-05').expense).not.toBe(
      summary(make(), '2026-06').expense,
    );
    expect(seeded(1)()).toBe(seeded(1)());
    const [newest] = page(make(), { first: 1 }).transactions.edges;
    expect(newest!.node['date'] <= '2026-12-16').toBe(true);
  });

  it('adds up to the cent, from the rows themselves', () => {
    const b = make();
    const s = summary(b, '2026-12');
    const of = (kind: string) =>
      s.byCategory
        .filter((c: Any) => c.kind === kind)
        .reduce((a: number, c: Any) => a + cents(c.total), 0);
    expect(cents(s.income)).toBe(of('income'));
    expect(cents(s.expense)).toBe(of('expense'));
    const rows = page(b, {
      first: 500,
      filter: { from: '2026-12-01', to: '2026-12-31', kind: 'regular' },
    }).transactions.edges.map((e) => cents(e.node['amount']));
    expect(cents(s.net)).toBe(rows.reduce((a, c) => a + c, 0));
    expect(s.trend.map((m: Any) => m.month)).toEqual([
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
    // The oldest month on the dashboard has a full trend too.
    for (const m of summary(b, '2026-01').trend)
      expect(m.expense).toBeGreaterThan(0);
  });

  it('leaves the card payment out, until someone says it is not a transfer', () => {
    const b = make();
    const before = summary(b, '2026-11');
    expect(before.transfersLeftOut).toBe(1);
    const [{ node: payment }] = page(b, {
      filter: { kind: 'transfer', from: '2026-11-01', to: '2026-11-30' },
    }).transactions.edges as [Any];
    call(b, 'UnmarkTransfer', { id: payment.id });
    const doubled = summary(b, '2026-11');
    expect(cents(doubled.expense)).toBe(
      cents(before.expense) - cents(payment.amount),
    );
    call(b, 'MarkTransfer', {
      id: payment.id,
      counterpartAccountId: 'demo-acc-card',
    });
    expect(summary(b, '2026-11')).toEqual(before);
  });

  it('pairs two rows, unmarks both, and a rollback leaves no half pair', async () => {
    vi.useFakeTimers();
    const b = make();
    const bank = page(b, { filter: { text: 'rentals' }, first: 1 }).transactions
      .edges[0]!.node as Any;
    const { id: job } = await b.upload({
      file: new File(
        [`h\n${bank.date},Other side,${-bank.amount}\n${bank.date},Same,1`],
        'x.csv',
      ),
      accountId: 'demo-acc-card',
    });
    await vi.advanceTimersByTimeAsync(40);
    vi.useRealTimers();
    const [side] = call(b, 'TransferCandidates', { id: bank.id })[
      'transferCandidates'
    ];
    const other = page(b, { filter: { text: 'same' } }).transactions.edges[0]!
      .node['id'];
    const row = call(b, 'MarkTransfer', { id: bank.id, pairWithId: side.id })[
      'markTransfer'
    ];
    expect(row).toMatchObject({
      kind: 'transfer',
      counterpartAccountId: 'demo-acc-card',
    });
    expect(() =>
      call(b, 'MarkTransfer', { id: bank.id, pairWithId: other }),
    ).toThrow('TRANSFER_ALREADY_PAIRED');
    expect(() =>
      call(b, 'MarkTransfer', {
        id: other,
        counterpartAccountId: 'demo-acc-card',
      }),
    ).toThrow('INVALID_TRANSFER');
    const kinds = () =>
      [bank.id, side.id].map(
        (id) =>
          page(b, { first: 999 }).transactions.edges.find(
            (e) => e.node['id'] === id,
          )?.node['kind'],
      );
    call(b, 'UnmarkTransfer', { id: side.id });
    expect(kinds()).toEqual(['regular', 'regular']);
    call(b, 'MarkTransfer', { id: bank.id, pairWithId: side.id });
    call(b, 'RollbackImport', { id: job });
    expect(kinds()).toEqual(['transfer', undefined]);
    expect(
      call(b, 'UnmarkTransfer', { id: bank.id })['unmarkTransfer'].kind,
    ).toBe('regular');
  });
});

describe('demo backend: bills', () => {
  const RANGE = { from: '2026-10-17', to: '2027-02-14' };
  const list = (b: ReturnType<typeof make>): Any[] =>
    call(b, 'BillOccurrences', RANGE)['billOccurrences'];
  const of = (b: ReturnType<typeof make>, name: string) =>
    list(b).filter((o) => o.bill.name === name);

  it('has paid, coming and overdue ones, matched with the rows', () => {
    const b = make();
    expect(of(b, 'Rent').map((o) => [o.dueDate, o.status])).toEqual([
      ['2026-11-01', 'paid'],
      ['2026-12-01', 'paid'],
      ['2027-01-01', 'due'],
      ['2027-02-01', 'due'],
    ]);
    expect(of(b, 'Electricity').map((o) => o.status)).toEqual([
      'paid',
      'paid',
      'due',
      'due',
    ]);
    expect(of(b, 'Water')[0]).toMatchObject({
      dueDate: '2026-12-12',
      status: 'due',
    });
    const paid = of(b, 'Rent')[0].transactionId;
    expect(
      page(b, { first: 999 }).transactions.edges.find(
        (e) => e.node['id'] === paid,
      )!.node['description'],
    ).toBe('Demo Rentals');
  });

  it('pays by hand, refuses a row twice, skips, and undoes for good', () => {
    const b = make();
    const [water] = of(b, 'Water');
    const [first, second] = call(b, 'BillCandidates', {
      occurrenceId: water.id,
    })['billCandidates'];
    expect(Math.abs(first.amount + 185)).toBeLessThanOrEqual(
      Math.abs(second.amount + 185),
    );
    const match = (occurrenceId: string, transactionId?: string) =>
      call(b, 'MatchBill', { occurrenceId, transactionId })['matchBill'];
    expect(match(water.id, first.id).status).toBe('paid');
    const [, , rent] = of(b, 'Rent');
    expect(() => match(rent.id, first.id)).toThrow(
      'TRANSACTION_ALREADY_MATCHED',
    );
    expect(match(rent.id).status).toBe('paid');
    const settle = (op: string, occurrenceId: string) =>
      call(b, op, { occurrenceId });
    expect(settle('SkipBill', water.id)['skipBill'].status).toBe('skipped');
    const [november] = of(b, 'Rent');
    settle('ReopenBill', november.id);
    expect(of(b, 'Rent')[0].status).toBe('due'); // not matched again
  });

  it('suggests the phone, adds it, and matches its past charges', () => {
    const b = make();
    const suggestions = () => call(b, 'BillSuggestions')['billSuggestions'];
    const [phone, ...rest] = suggestions();
    expect(rest).toEqual([]);
    expect(phone).toMatchObject({
      name: 'Phone Demo',
      startsOn: '2027-01-05',
      everyMonths: 1,
    });
    call(b, 'DismissBillSuggestion', { id: phone.id });
    expect(suggestions()).toEqual([]);
    const { createBill } = call(b, 'CreateBill', {
      input: { ...phone, startsOn: '2026-12-05', endsOn: null },
    });
    expect(of(b, 'Phone Demo')[0].status).toBe('paid');
    call(b, 'UpdateBill', {
      id: createBill.id,
      input: { startsOn: '2026-12-10', dayOfMonth: 10 },
    });
    expect(of(b, 'Phone Demo').map((o) => o.dueDate)).toEqual([
      '2026-12-05', // paid: it stays
      '2027-01-10',
      '2027-02-10',
    ]);
    call(b, 'DeleteBill', { id: createBill.id });
    expect(of(b, 'Phone Demo')).toEqual([]);
    expect(call(b, 'Bills')['bills']).toHaveLength(4);
  });
});

describe('demo backend: transfer suggestions', () => {
  it('offers the card payment nobody marked; yes takes it out of the totals', () => {
    const b = make();
    const [s] = call(b, 'Suggestions')['suggestions'];
    expect(s).toMatchObject({
      kind: 'card_settlement',
      transactions: [{ description: 'Card Payment Demo' }],
    });
    expect(s.transactions[0].date).toBe('2026-10-10');
    const spent = () =>
      call(b, 'MonthSummary', { month: '2026-10' })['monthSummary'].expense;
    const before = spent();
    call(b, 'AcceptSuggestion', { id: s.id });
    expect(Math.round((before - spent()) * 100)).toBe(
      Math.round(-s.transactions[0].amount * 100),
    );
    expect(call(b, 'Suggestions')['suggestions']).toEqual([]);
    expect(() => call(b, 'AcceptSuggestion', { id: s.id })).toThrow(
      'SUGGESTION_NOT_FOUND',
    );
  });

  it('forgets one that was refused', () => {
    const b = make();
    const [s] = call(b, 'Suggestions')['suggestions'];
    call(b, 'DismissSuggestion', { id: s.id });
    expect(call(b, 'Suggestions')['suggestions']).toEqual([]);
  });

  it('a rule has one target: setting one clears the other', () => {
    const b = make();
    const update = (input: object) =>
      call(b, 'UpdateRule', { id: 'demo-rule-seed', input })['updateRule'];
    expect(update({ transferAccountId: 'demo-acc-card' })).toMatchObject({
      categoryId: null,
      transferAccountId: 'demo-acc-card',
    });
    expect(update({ priority: 3 })).toMatchObject({
      transferAccountId: 'demo-acc-card',
      priority: 3,
    });
  });
});

describe('demo backend: the year', () => {
  const yearOf = (b: ReturnType<typeof make>, year: number) =>
    call(b, 'YearSummary', { year })['yearSummary'];
  const cents = (n: number) => Math.round(n * 100);

  it('is its twelve months, next to the same part of the year before', () => {
    const b = make();
    const y = yearOf(b, 2026);
    expect(y.months).toHaveLength(12);
    for (const m of y.months)
      expect(m.net).toBe(
        call(b, 'MonthSummary', { month: m.month })['monthSummary'].net,
      );
    expect(cents(y.net)).toBe(
      y.months.reduce((a: number, m: Any) => a + cents(m.net), 0),
    );
    expect(cents(y.expense)).toBe(
      y.byCategory
        .filter((c: Any) => c.kind === 'expense')
        .reduce((a: number, c: Any) => a + cents(c.total), 0),
    );
    expect(y.transfersLeftOut).toBeGreaterThan(0);
    expect(y.previousTo).toBe('2025-12-16');
    // The demo starts in July 2025, and December only counts up to the 16th.
    const last = yearOf(b, 2025);
    expect(y.previous.expense).toBeLessThan(last.expense);
    expect(last.previous).toBeNull();
    expect(last.previousTo).toBe('2024-12-31');
  });

  it('a year without rows has nothing to show', () => {
    expect(yearOf(make(), 2020)).toMatchObject({
      income: 0,
      byCategory: [],
      previous: null,
    });
  });
});

describe('demo backend: files and deletion', () => {
  const t = (key: string) => key.split('.').at(-1)!;

  it('writes the rows a filter shows, with names', async () => {
    const b = make();
    const filter = { from: '2026-12-01', to: '2026-12-31' };
    const rows = page(b, { first: 500, filter }).transactions.edges;
    const text = await b.exportCsv('transactions', filter, t);
    const [header, ...lines] = text.trimEnd().split('\r\n');
    expect(header).toContain('date,account,description');
    expect(lines).toHaveLength(rows.length);
    expect(lines[0]).toContain('Demo ');
    expect(lines.join()).toContain('groceries');
  });

  it.each([
    ['bills', 'Demo Checking'],
    ['valuations', 'Demo Apartment'],
    ['goals', 'Demo Savings Plan'],
  ] as const)('writes %s', async (kind, content) => {
    expect(await make().exportCsv(kind, {}, t)).toContain(content);
  });

  it('deletes everything, for an owner who typed the word', () => {
    const b = make();
    const refused = (code: string) => expect.objectContaining({ code });
    expect(() => call(b, 'DeleteHousehold', { confirmation: 'x' })).toThrow(
      refused('CONFIRMATION_REQUIRED'),
    );
    call(b, 'AcceptInvite'); // now a member of someone else's
    expect(() =>
      call(b, 'DeleteHousehold', { confirmation: 'DELETE' }),
    ).toThrow(refused('FORBIDDEN'));
    call(b, 'LeaveHousehold');
    call(b, 'DeleteHousehold', { confirmation: 'DELETE' });
    expect(page(b).transactions.edges).toEqual([]);
    for (const [op, field] of [
      ['Accounts', 'accounts'],
      ['Rules', 'rules'],
      ['Bills', 'bills'],
      ['Holdings', 'holdings'],
      ['Goals', 'goals'],
    ] as const)
      expect(call(b, op)[field]).toEqual([]);
    expect(call(b, 'Categories')['categories'].length).toBeGreaterThan(5);
    expect(call(b, 'Budgets', { month: '2026-12' })['budgets']).toEqual([]);
    const { members } = call(b, 'Household')['household'];
    expect(members).toMatchObject([{ userId: 'demo-user', role: 'owner' }]);
  });
});

describe('demo backend: the connected app', () => {
  it('a waiting purchase counts only once it is confirmed', () => {
    const b = make();
    const spent = () =>
      call(b, 'MonthSummary', { month: '2026-12' })['monthSummary'].expense;
    const before = spent();
    const [draft] = call(b, 'Drafts')['drafts'];
    expect(draft).toMatchObject({ amount: -184.9, origin: 'draft' });
    call(b, 'UpdateTransaction', {
      id: draft.id,
      input: { categoryId: 'demo-cat-groceries' },
    });
    expect(spent()).toBe(before);
    call(b, 'ConfirmDraft', { id: draft.id });
    expect(call(b, 'Drafts')['drafts']).toEqual([]);
    expect(spent()).toBeCloseTo(before + 184.9, 2);

    const other = make();
    call(other, 'DeleteTransaction', { id: draft.id });
    expect(call(other, 'Drafts')['drafts']).toEqual([]);
  });

  it('connects, moves to another account and disconnects', () => {
    const b = make();
    const links = () => call(b, 'Connections')['connections'].links;
    expect(links()).toHaveLength(1);
    expect(call(b, 'CreatePairingCode')['createPairingCode'].code).toMatch(
      /^\w{4}-\w{4}-\w{4}$/,
    );
    expect(() =>
      call(b, 'ConnectApp', { input: { url: 'chores.example' } }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_PEER_URL' }));
    const { id } = call(b, 'ConnectApp', {
      input: { url: 'https://two.example/x', draftAccountId: 'a' },
    })['connectApp'];
    call(b, 'SetConnectionAccount', { id, draftAccountId: 'b' });
    expect(links()[1]).toMatchObject({
      host: 'two.example',
      draftAccountId: 'b',
    });
    call(b, 'DisconnectApp', { id });
    expect(links()).toHaveLength(1);
  });
});

describe('demo backend: rows typed in by hand', () => {
  it('adds, edits and deletes one, and the totals follow', () => {
    const b = make();
    const spent = () =>
      Math.round(
        call(b, 'MonthSummary', { month: '2026-12' })['monthSummary'].expense *
          100,
      );
    const before = spent();
    const row = call(b, 'CreateTransaction', {
      input: {
        accountId: 'demo-acc-checking',
        date: '2026-12-16',
        description: 'Kiosk',
        amount: -12.5,
        categoryId: 'demo-cat-dining',
      },
    })['createTransaction'];
    expect(row).toMatchObject({ origin: 'manual', currency: 'ILS' });
    expect(spent()).toBe(before + 1250);
    const { id } = row;
    call(b, 'UpdateManualTransaction', { id, input: { amount: -10 } });
    expect(spent()).toBe(before + 1000);

    // Paired rows keep matching; the other side survives the deletion, unpaired.
    const other = call(b, 'CreateTransaction', {
      input: { ...row, accountId: 'demo-acc-card', amount: 10 },
    })['createTransaction'];
    call(b, 'MarkTransfer', { id, pairWithId: other.id });
    expect(() =>
      call(b, 'UpdateManualTransaction', { id, input: { amount: -1 } }),
    ).toThrow('TRANSACTION_PAIRED');
    call(b, 'DeleteTransaction', { id });
    expect(spent()).toBe(before);
    const left = page(b, { filter: { text: 'kiosk' } }).transactions.edges;
    expect(left.map((e) => e.node)).toMatchObject([
      { id: other.id, kind: 'transfer', transferPairId: null },
    ]);
  });

  it('refuses to edit or delete an imported row', () => {
    const b = make();
    const id = page(b, { filter: { text: 'rentals' }, first: 1 }).transactions
      .edges[0]!.node['id'];
    for (const op of ['UpdateManualTransaction', 'DeleteTransaction'])
      expect(() => call(b, op, { id, input: {} })).toThrow(
        'TRANSACTION_IMPORTED',
      );
  });
});

describe('demo backend: settings state', () => {
  it('creates, updates and deletes accounts; an account with transactions is protected', () => {
    const b = make();
    const created = call(b, 'CreateAccount', {
      input: { name: 'Cash', type: 'cash', currency: 'ILS' },
    })['createAccount'];
    expect(call(b, 'Accounts')['accounts']).toHaveLength(3);
    call(b, 'UpdateAccount', { id: created.id, input: { name: 'Wallet' } });
    expect(call(b, 'Accounts')['accounts'].at(-1).name).toBe('Wallet');
    const input = { name: 'Dollars', type: 'bank', currency: 'USD' };
    expect(() => call(b, 'CreateAccount', { input })).toThrow(
      'CURRENCY_MISMATCH',
    );
    expect(() => call(b, 'UpdateAccount', { id: created.id, input })).toThrow(
      'CURRENCY_MISMATCH',
    );
    expect(call(b, 'DeleteAccount', { id: created.id })['deleteAccount']).toBe(
      true,
    );
    expect(() => call(b, 'DeleteAccount', { id: 'demo-acc-card' })).toThrow(
      'ACCOUNT_IN_USE',
    );
  });

  it('manages custom categories but locks the system ones', () => {
    const b = make();
    const c = call(b, 'CreateCategory', {
      input: { name: 'Pets', kind: 'expense', color: '#112233' },
    })['createCategory'];
    expect(c.systemKey).toBeNull();
    call(b, 'UpdateCategory', { id: c.id, input: { name: 'Pet care' } });
    expect(
      call(b, 'Categories')['categories'].find((x: Any) => x.id === c.id).name,
    ).toBe('Pet care');
    const [row] = call(b, 'Transactions', { first: 1 })['transactions'].edges;
    call(b, 'UpdateTransaction', {
      id: row.node.id,
      input: { categoryId: c.id },
    });
    call(b, 'CreateRule', {
      input: { match: 'contains', pattern: 'vet', categoryId: c.id },
    });
    expect(call(b, 'DeleteCategory', { id: c.id })['deleteCategory']).toBe(
      true,
    );
    expect(call(b, 'Rules')['rules']).toHaveLength(1);
    expect(
      call(b, 'Transactions', { first: 1 })['transactions'].edges[0].node
        .categoryId,
    ).toBeNull();
    expect(() => call(b, 'DeleteCategory', { id: 'demo-cat-housing' })).toThrow(
      'CATEGORY_SYSTEM_LOCKED',
    );
    expect(() =>
      call(b, 'UpdateCategory', { id: 'demo-cat-housing', input: {} }),
    ).toThrow('CATEGORY_SYSTEM_LOCKED');
  });

  it('manages rules, and remembers a budget that was set', () => {
    const b = make();
    const r = call(b, 'CreateRule', {
      input: {
        match: 'contains',
        pattern: 'x',
        categoryId: 'demo-cat-dining',
        priority: 1,
      },
    })['createRule'];
    call(b, 'UpdateRule', { id: r.id, input: { priority: 5 } });
    expect(
      call(b, 'Rules')['rules'].find((x: Any) => x.id === r.id).priority,
    ).toBe(5);
    call(b, 'DeleteRule', { id: r.id });
    expect(call(b, 'Rules')['rules']).toHaveLength(1);

    const line = call(b, 'Budgets', { month: '2026-12' })['budgets'][0];
    call(b, 'SetBudget', {
      input: { categoryId: line.categoryId, month: '2026-12', planned: 1234 },
    });
    const after = call(b, 'Budgets', { month: '2026-12' })['budgets'][0];
    expect(after.planned).toBe(1234);
    expect(after.remaining).toBe(Math.round((1234 - line.actual) * 100) / 100);
  });

  it('household: members, an invite token, and accepting', () => {
    const b = make();
    expect(call(b, 'Household')['household'].members).toHaveLength(2);
    expect(call(b, 'InviteMember')['inviteMember'].token).toMatch(
      /^demo-invite-/,
    );
    const joined = call(b, 'AcceptInvite', { token: 't' })['acceptInvite'];
    expect(call(b, 'Household')['household'].id).toBe(joined.id);
    const { myHouseholds } = call(b, 'MyHouseholds');
    expect(myHouseholds).toHaveLength(2);
  });

  it('household: switching, names, owners and leaving', () => {
    const b = make();
    const leave = () => call(b, 'LeaveHousehold')['leaveHousehold'];
    expect(leave).toThrow('LAST_OWNER');
    const joined = call(b, 'AcceptInvite', { token: 't' })['acceptInvite'];
    call(b, 'UpdateDisplayName', { displayName: ' Dana ' });
    const members = () => call(b, 'Household')['household'].members;
    expect(members().map((m: Any) => m.displayName)).toEqual(['Gil', 'Dana']);
    call(b, 'MakeOwner', { memberId: members()[1].id });
    expect(members()[1].role).toBe('owner');
    call(b, 'SwitchHousehold', { id: 'demo-household' });
    expect(members()[1].displayName).toBe('Noa');
    call(b, 'SwitchHousehold', { id: joined.id });
    expect(leave()).toBe(true);
    expect(call(b, 'Household')['household'].id).toBe('demo-household');
    call(b, 'AcceptInvite', { token: 't' });
    call(b, 'RemoveMember', { memberId: members()[0].id });
    expect(members()).toHaveLength(1);
  });
});

describe('parseCsv', () => {
  it('reads date,description,amount and reports bad rows with their file row number', () => {
    const { rows, errors } = parseCsv(
      'Date,Description,Amount\n2026-12-01,Fake A,-10.5\nnot-a-date,Fake B,1\n2026-12-02,,5\n2026-12-03,Fake C,abc\n',
    );
    expect(rows).toEqual([
      { date: '2026-12-01', description: 'Fake A', amount: -10.5 },
    ]);
    expect(errors).toEqual([
      { row: 3, code: 'ROW_INVALID_DATE' },
      { row: 4, code: 'ROW_MISSING_DESCRIPTION' },
      { row: 5, code: 'ROW_INVALID_AMOUNT' },
    ]);
  });
});

describe('demo backend: imports', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const csv = (body: string) =>
    new File([`Date,Description,Amount\n${body}`], 'fake.csv', {
      type: 'text/csv',
    });

  it('simulates progress events, inserts rows, then reports duplicates on a re-upload and rolls back', async () => {
    const b = make();
    const events: string[] = [];
    const changed = vi.fn();
    b.subscribe('ImportProgress', (e) => events.push(e['event'] as string));
    b.subscribe('TransactionsChanged', changed);
    const file = csv(
      '2026-12-05,Fake Import A,-5\n2026-12-06,Fake Import B,-6\nbad,Fake C,1\n',
    );

    const { id } = await b.upload({ file, accountId: 'demo-acc-checking' });
    expect(call(b, 'ImportJobs')['importJobs'][0].status).toBe('queued');
    await vi.advanceTimersByTimeAsync(40);
    expect(events).toEqual(['started', 'progress', 'completed']);
    expect(changed).toHaveBeenCalledOnce();
    const job = call(b, 'ImportJobs')['importJobs'][0];
    expect(job).toMatchObject({
      id,
      status: 'completed',
      total: 3,
      inserted: 2,
      duplicates: 0,
      failed: 1,
    });
    expect(job.errors).toEqual([{ row: 4, code: 'ROW_INVALID_DATE' }]);
    expect(
      page(b, { filter: { text: 'Fake Import' } }).transactions.edges,
    ).toHaveLength(2);

    await b.upload({ file, accountId: 'demo-acc-checking' });
    await vi.advanceTimersByTimeAsync(40);
    expect(call(b, 'ImportJobs')['importJobs'][0]).toMatchObject({
      inserted: 0,
      duplicates: 2,
    });

    call(b, 'RollbackImport', { id });
    expect(call(b, 'ImportJobs')['importJobs'][1].rolledBack).toBe(true);
    expect(
      page(b, { filter: { text: 'Fake Import' } }).transactions.edges,
    ).toHaveLength(0);
  });

  it('unsubscribing stops delivery', async () => {
    const b = make();
    const got = vi.fn();
    const off = b.subscribe('ImportProgress', got);
    off();
    await b.upload({ file: csv(''), accountId: 'demo-acc-card' });
    await vi.advanceTimersByTimeAsync(40);
    expect(got).not.toHaveBeenCalled();
  });
});
