import { gql } from '@apollo/client';
import { MonthSummaryDocument } from '@hl/insights/client';
import {
  CategoriesDocument,
  TransactionsChangedDocument,
  TransactionsDocument,
  UpdateTransactionDocument,
} from '@hl/ledger/client';
import { BudgetsDocument } from '@hl/budgeting/client';
import { describe, expect, it, vi } from 'vitest';
import { createApolloClient } from '../lib/apollo/client';
import { createDemoBackend } from './backend';
import { createDemoLink, resolveDemo } from './link';

const NOW = new Date(2026, 11, 16);

function setup() {
  const backend = createDemoBackend(NOW);
  const client = createApolloClient({
    getToken: async () => null,
    link: createDemoLink(0, backend),
  });
  return { backend, client };
}

describe('demo backend + link (fake data, no network)', () => {
  it('serves the dashboard: summary, budgets and categories', async () => {
    const { client } = setup();
    const summary = await client.query({
      query: MonthSummaryDocument,
      variables: { month: '2026-12' },
    });
    expect(summary.data?.monthSummary.trend).toHaveLength(6);
    expect(summary.data?.monthSummary.byCategory.length).toBeGreaterThan(5);
    const budgets = await client.query({
      query: BudgetsDocument,
      variables: { month: '2026-12' },
    });
    expect(budgets.data?.budgets[0]?.planned).toBeGreaterThan(0);
    const categories = await client.query({ query: CategoriesDocument });
    expect(categories.data?.categories.length).toBeGreaterThan(5);
  });

  it('pages transactions by cursor, newest first, and filters by month', async () => {
    const { client } = setup();
    const first = await client.query({
      query: TransactionsDocument,
      variables: { first: 20 },
    });
    const { edges, pageInfo } = first.data!.transactions;
    expect(edges).toHaveLength(20);
    expect(pageInfo.hasNextPage).toBe(true);
    const dates = edges.map((e) => e.node.date);
    expect([...dates].sort().reverse()).toEqual(dates);

    const next = await client.query({
      query: TransactionsDocument,
      variables: { first: 20, after: pageInfo.endCursor },
      fetchPolicy: 'network-only',
    });
    // The cache field policy appended the page to the list (no repeats).
    const merged = next.data!.transactions.edges.map((e) => e.cursor);
    expect(merged).toHaveLength(40);
    expect(new Set(merged).size).toBe(40);

    const month = await client.query({
      query: TransactionsDocument,
      variables: { filter: { from: '2026-10-01', to: '2026-10-31' } },
      fetchPolicy: 'network-only',
    });
    expect(month.data!.transactions.edges.length).toBeGreaterThan(0);
    month.data!.transactions.edges.forEach((e) =>
      expect(e.node.date.startsWith('2026-10')).toBe(true),
    );
  });

  it('re-categorizes a transaction and tells subscribers', async () => {
    const { client, backend } = setup();
    const events: string[] = [];
    const off = backend.subscribe('TransactionsChanged', () =>
      events.push('transactions'),
    );
    backend.subscribe('SummaryChanged', () => events.push('summary'));
    const list = await client.query({ query: TransactionsDocument });
    const tx = list.data!.transactions.edges[0]!.node;
    const { data } = await client.mutate({
      mutation: UpdateTransactionDocument,
      variables: { id: tx.id, input: { categoryId: 'demo-cat-health' } },
    });
    expect(data?.updateTransaction.categoryId).toBe('demo-cat-health');
    await Promise.resolve();
    expect(events).toEqual(['transactions', 'summary']);
    off();
  });

  it('errors for an unknown transaction and an operation it does not know', async () => {
    const { client, backend } = setup();
    expect(() =>
      backend.resolve('UpdateTransaction', { id: 'nope', input: {} }),
    ).toThrow(/unknown id/);
    await expect(
      client.query({
        query: gql`
          query Nope {
            me {
              id
            }
          }
        `,
      }),
    ).rejects.toThrow(/no data for Nope/);
    expect(resolveDemo('Nope', {})).toBeUndefined();
    expect(resolveDemo('Me', {})).toBeDefined();
    expect(resolveDemo('MyHouseholds', {})).toMatchObject({
      myHouseholds: [{ members: [{ role: 'owner' }] }],
    });
    expect(resolveDemo('UpdateLocale', { locale: 'he' })).toEqual({
      updateLocale: { id: 'demo-user', locale: 'he' },
    });
  });

  it('subscriptions deliver events to the client and stop when disposed', async () => {
    const { client } = setup();
    const received = vi.fn();
    const subscription = client
      .subscribe({ query: TransactionsChangedDocument })
      .subscribe({ next: received });
    const list = await client.query({ query: TransactionsDocument });
    const id = list.data!.transactions.edges[0]!.node.id;
    const update = () =>
      client.mutate({
        mutation: UpdateTransactionDocument,
        variables: { id, input: { categoryId: null } },
      });
    await update();
    await Promise.resolve();
    expect(received).toHaveBeenCalledTimes(1);
    subscription.unsubscribe();
    await update();
    await Promise.resolve();
    expect(received).toHaveBeenCalledTimes(1);
  });
});
