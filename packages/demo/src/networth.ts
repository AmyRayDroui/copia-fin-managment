import { neededPerMonth } from '@hl/goals';
import type { GoalRowFragment, HoldingRowFragment } from '@hl/graphql';
import { round2, sum } from '@hl/money';
import {
  monthEnd,
  monthsBetween,
  netWorthHistory,
  valueOn,
} from '@hl/networth';
import { shiftMonth } from '@hl/budgeting';
import { dayOf, monthOf } from './seed.js';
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

type Goal = Omit<GoalRowFragment, 'saved' | 'neededPerMonth'>;

/** Like the API: the opening balance plus every later row, and the unseen side of a transfer. */
export function balanceOn(
  s: DemoState,
  accountId: string,
  day: string,
): number | undefined {
  const { openingBalance, openingDate } = find(s.accounts, accountId) as {
    openingBalance?: number | null;
    openingDate?: string | null;
  };
  if (openingBalance == null || !openingDate || openingDate > day)
    return undefined;
  const later = s.transactions.filter(
    (t) => t.date > openingDate && t.date <= day,
  );
  return sum([
    openingBalance,
    ...later.filter((t) => t.accountId === accountId).map((t) => t.amount),
    ...later
      .filter((t) => t.counterpartAccountId === accountId && !t.transferPairId)
      .map((t) => -t.amount),
  ]);
}

export function netWorthOperations(s: DemoState): Operations {
  const today = dayOf(s.now);
  const ago = (months: number) => `${shiftMonth(monthOf(s.now), -months)}-01`;
  const holding = (
    kind: string,
    name: string,
    values: [months: number, value: number][],
  ): HoldingRowFragment => ({
    id: s.nextId('holding'),
    kind,
    name,
    closedOn: null,
    valuations: values.map(([m, value]) => ({ date: ago(m), value })),
  });
  // Newest value first.
  const holdings = [
    holding('property', 'Demo Apartment', [
      [5, 1_890_000],
      [17, 1_820_000],
    ]),
    holding('savings', 'Demo Savings Plan', [
      [0, 48_500],
      [3, 45_200],
      [6, 41_800],
      [9, 38_600],
      [12, 35_000],
    ]),
    holding('mortgage', 'Demo Mortgage', [
      [0, 1_042_000],
      [6, 1_061_000],
      [12, 1_080_000],
    ]),
  ];
  const checks = new Map<string, { date: string; balance: number }>();
  const goals: Goal[] = [
    {
      id: s.nextId('goal'),
      name: 'Emergency fund',
      target: 60_000,
      targetDate: `${shiftMonth(monthOf(s.now), 10)}-01`,
      linkedAccountId: null,
      linkedHoldingId: holdings[1]!.id,
      contributions: [],
    },
    {
      id: s.nextId('goal'),
      name: 'Family trip',
      target: 14_000,
      targetDate: `${shiftMonth(monthOf(s.now), 7)}-01`,
      linkedAccountId: null,
      linkedHoldingId: null,
      contributions: [2500, 1500, 3000].map((amount, i) => ({
        id: s.nextId('contribution'),
        date: ago(i),
        amount,
      })),
    },
  ];

  s.onWipe.push(() => {
    holdings.length = 0;
    goals.length = 0;
    checks.clear();
  });

  const difference = (id: string, c: { date: string; balance: number }) => {
    const ours = balanceOn(s, id, c.date);
    return ours === undefined
      ? null
      : typed('BalanceCheck', { ...c, difference: round2(c.balance - ours) });
  };
  const goalView = (g: Goal) => {
    const now = monthEnd(monthOf(s.now));
    const linked = holdings.find((h) => h.id === g.linkedHoldingId);
    const saved = g.linkedAccountId
      ? (balanceOn(s, g.linkedAccountId, now) ?? null)
      : g.linkedHoldingId
        ? ((linked && valueOn(linked, now)) ?? null)
        : sum(g.contributions.map((c) => c.amount));
    return typed('Goal', {
      ...g,
      contributions: typedAll('GoalContribution', g.contributions),
      saved,
      neededPerMonth:
        saved === null
          ? null
          : neededPerMonth(g.target, saved, g.targetDate, today),
    });
  };
  const view = (h: HoldingRowFragment) =>
    typed('Holding', {
      ...h,
      valuations: typedAll('Valuation', h.valuations),
    });
  const goalInput = (v: Record<string, unknown>) => ({
    targetDate: null,
    linkedAccountId: null,
    linkedHoldingId: null,
    ...(input(v) as Pick<Goal, 'name' | 'target'>),
  });

  return {
    SetOpeningBalance: (v) => ({
      setOpeningBalance: typed(
        'Account',
        Object.assign(find(s.accounts, v['accountId']), {
          openingBalance: v['balance'] ?? null,
          openingDate: v['date'] ?? null,
        }),
      ),
    }),
    AccountBalances: (v) => ({
      accountBalances: s.accounts.map(({ id }) => {
        const check = checks.get(id);
        return typed('AccountBalance', {
          accountId: id,
          balance: balanceOn(s, id, String(v['on'])) ?? null,
          lastCheck: check ? difference(id, check) : null,
        });
      }),
    }),
    CheckBalance: (v) => {
      const id = String(v['accountId']);
      const check = { date: String(v['date']), balance: Number(v['balance']) };
      const result = difference(id, check);
      if (!result) throw fail('NO_OPENING_BALANCE');
      checks.set(id, check);
      return { checkBalance: result };
    },
    Holdings: () => ({ holdings: holdings.map(view) }),
    NetWorth: (v) => ({
      netWorth: typedAll(
        'NetWorthPoint',
        netWorthHistory(
          monthsBetween(String(v['fromMonth']), String(v['toMonth'])),
          (day) => s.accounts.flatMap(({ id }) => balanceOn(s, id, day) ?? []),
          holdings,
        ),
      ),
    }),
    CreateHolding: (v) => {
      const h = {
        ...holding(
          String(input(v)['kind']),
          String(input(v)['name']).trim(),
          [],
        ),
        valuations: [v['first'] as { date: string; value: number }],
      };
      holdings.push(h);
      return { createHolding: view(h) };
    },
    UpdateHolding: (v) => ({
      updateHolding: view(Object.assign(find(holdings, v['id']), input(v))),
    }),
    RecordValuation: (v) => {
      const h = find(holdings, v['holdingId']);
      const next = v['valuation'] as { date: string; value: number };
      h.valuations = [
        next,
        ...h.valuations.filter((x) => x.date !== next.date),
      ].sort((a, b) => b.date.localeCompare(a.date));
      return { recordValuation: view(h) };
    },
    DeleteValuation: (v) => {
      const h = find(holdings, v['holdingId']);
      h.valuations = h.valuations.filter((x) => x.date !== v['date']);
      return { deleteValuation: view(h) };
    },
    CloseHolding: (v) => ({
      closeHolding: view(
        Object.assign(find(holdings, v['id']), { closedOn: v['on'] ?? null }),
      ),
    }),
    DeleteHolding: (v) => {
      for (const g of goals)
        if (g.linkedHoldingId === v['id']) g.linkedHoldingId = null;
      return { deleteHolding: drop(holdings, v['id']) };
    },
    Goals: () => ({ goals: goals.map(goalView) }),
    CreateGoal: (v) => {
      const g = { ...goalInput(v), id: s.nextId('goal'), contributions: [] };
      goals.push(g);
      return { createGoal: goalView(g) };
    },
    UpdateGoal: (v) => ({
      updateGoal: goalView(Object.assign(find(goals, v['id']), goalInput(v))),
    }),
    DeleteGoal: (v) => ({ deleteGoal: drop(goals, v['id']) }),
    AddContribution: (v) => {
      const g = find(goals, v['goalId']);
      g.contributions = [
        {
          id: s.nextId('contribution'),
          date: String(v['date']),
          amount: Number(v['amount']),
        },
        ...g.contributions,
      ].sort((a, b) => b.date.localeCompare(a.date));
      return { addContribution: goalView(g) };
    },
    DeleteContribution: (v) => {
      const g = goals.find((x) =>
        x.contributions.some((c) => c.id === v['id']),
      );
      if (!g) throw fail('GOAL_NOT_FOUND');
      g.contributions = g.contributions.filter((c) => c.id !== v['id']);
      return { deleteContribution: goalView(g) };
    },
  };
}
