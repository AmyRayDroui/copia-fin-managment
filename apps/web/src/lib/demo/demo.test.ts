import { BudgetsDocument } from '@hl/budgeting/client';
import { MonthSummaryDocument } from '@hl/insights/client';
import { CategoriesDocument } from '@hl/ledger/client';
import { MeDocument, UpdateLocaleDocument } from '@hl/identity/client';
import { describe, expect, it } from 'vitest';
import { createApolloClient } from '../apollo/client';
import { buildSlices } from '../../features/insights/lib/slices';
import { MAX_SLICES } from '../../features/insights/lib/slices';
import {
  DEMO_CATEGORIES,
  demoBudgets,
  demoMonthSummary,
  seeded,
} from './fixtures';
import { createDemoLink, resolveDemo } from './link';

const cents = (n: number) => Math.round(n * 100);

describe('demo fixtures (fake data only)', () => {
  it('is deterministic per month and differs between months', () => {
    expect(demoMonthSummary('2026-05')).toEqual(demoMonthSummary('2026-05'));
    expect(demoMonthSummary('2026-05').monthSummary.expense).not.toBe(
      demoMonthSummary('2026-06').monthSummary.expense,
    );
    const a = seeded(1);
    expect([a(), a()]).toEqual([
      seeded(1)(),
      (() => {
        const r = seeded(1);
        r();
        return r();
      })(),
    ]);
  });

  it('totals add up exactly: net = income - expense, to the cent', () => {
    const { monthSummary: s } = demoMonthSummary('2026-12');
    const sum = (kind: string) =>
      s.byCategory
        .filter((c) => c.kind === kind)
        .reduce((a, c) => a + cents(c.total), 0);
    expect(cents(s.expense)).toBe(sum('expense'));
    expect(cents(s.income)).toBe(sum('income'));
    expect(cents(s.net)).toBe(cents(s.income) - cents(s.expense));
    s.trend.forEach((m) =>
      expect(cents(m.net)).toBe(cents(m.income) - cents(m.expense)),
    );
  });

  it('has a six-month trend ending at the month, oldest first', () => {
    const { trend } = demoMonthSummary('2026-02').monthSummary;
    expect(trend.map((m) => m.month)).toEqual([
      '2025-09',
      '2025-10',
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
    expect(trend.at(-1)!.expense).toBe(
      demoMonthSummary('2026-02').monthSummary.expense,
    );
  });

  it('budgets reference the same categories and exercise the "Other" slice', () => {
    const budgets = demoBudgets('2026-12').budgets;
    const ids = new Set(DEMO_CATEGORIES.map((c) => c.id));
    expect(budgets.every((b) => ids.has(b.categoryId))).toBe(true);
    const slices = buildSlices(
      demoMonthSummary('2026-12').monthSummary.byCategory,
      budgets,
    );
    expect(slices).toHaveLength(MAX_SLICES);
    expect(slices.at(-1)!.isOther).toBe(true);
    budgets.forEach((b) =>
      expect(cents(b.remaining)).toBe(cents(b.planned) - cents(b.actual)),
    );
  });
});

describe('demo link', () => {
  it('answers every operation the dashboard uses, through a real Apollo client', async () => {
    const client = createApolloClient({
      getToken: async () => null,
      link: createDemoLink(0),
    });
    expect((await client.query({ query: MeDocument })).data?.me.id).toBe(
      'demo-user',
    );
    expect(
      (await client.query({ query: CategoriesDocument })).data?.categories,
    ).toHaveLength(DEMO_CATEGORIES.length);
    expect(
      (
        await client.query({
          query: MonthSummaryDocument,
          variables: { month: '2026-12' },
        })
      ).data?.monthSummary.month,
    ).toBe('2026-12');
    expect(
      (
        await client.query({
          query: BudgetsDocument,
          variables: { month: '2026-12' },
        })
      ).data?.budgets.length,
    ).toBeGreaterThan(0);
    expect(
      (
        await client.mutate({
          mutation: UpdateLocaleDocument,
          variables: { locale: 'he' },
        })
      ).data?.updateLocale.locale,
    ).toBe('he');
  });

  it('resolves SetBudget and rejects unknown operations', async () => {
    expect(
      resolveDemo('SetBudget', {
        input: { categoryId: 'c', month: '2026-12', planned: 9 },
      }),
    ).toEqual({
      setBudget: {
        categoryId: 'c',
        month: '2026-12',
        planned: 9,
        actual: 0,
        remaining: 9,
      },
    });
    expect(resolveDemo('Nope', {})).toBeUndefined();
    const client = createApolloClient({
      getToken: async () => null,
      link: createDemoLink(0),
    });
    await expect(
      client.query({
        query: (await import('@apollo/client')).gql`query Nope { ping }`,
      }),
    ).rejects.toThrow(/no data for Nope/);
  });
});
