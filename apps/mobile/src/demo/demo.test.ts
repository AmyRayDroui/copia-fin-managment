import { gql } from '@apollo/client';
import { MonthSummaryDocument } from '@hl/insights/client';
import {
  CategoriesDocument,
  TransactionsChangedDocument,
  TransactionsDocument,
  UpdateTransactionDocument,
} from '@hl/ledger/client';
import { BudgetsDocument } from '@hl/budgeting/client';
import { createDemoBackend, createDemoLink } from '@hl/demo';
import { describe, expect, it, vi } from 'vitest';
import { ImportJobsDocument } from '@hl/ingestion/client';
import { createApolloClient } from '../lib/apollo/client';
import { startSubscriptions } from '../lib/live/subscribe';

const NOW = new Date(2026, 11, 16);

function setup() {
  const backend = createDemoBackend({ now: NOW });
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

  it('imports a statement and follows it to the end, with the rows that failed', async () => {
    const backend = createDemoBackend({ now: NOW, stepMs: 5 });
    const client = createApolloClient({
      getToken: async () => null,
      link: createDemoLink(0, backend),
    });
    const jobs = client.watchQuery({ query: ImportJobsDocument });
    const seen: string[] = [];
    const watching = jobs.subscribe(({ data }) => {
      const job = data?.importJobs?.[0];
      if (job?.status && seen.at(-1) !== job.status) seen.push(job.status);
    });
    const stop = startSubscriptions(client);
    const text = [
      'date,description,amount',
      '2026-12-01,Demo Shop,-10',
      '2026-12-01,Demo Shop,-10',
      '2026-12-02,,-5',
    ].join('\n');
    const file = Object.assign(new Blob([text]), { name: 'fake.csv' });
    await backend.upload({ file, accountId: 'demo-acc-card' });
    await vi.waitFor(() => expect(seen.at(-1)).toBe('completed'));
    stop();
    watching.unsubscribe();
    expect(jobs.getCurrentResult().data?.importJobs?.[0]).toMatchObject({
      total: 3,
      inserted: 1,
      duplicates: 1,
      failed: 1,
      errors: [{ row: 4, code: 'ROW_MISSING_DESCRIPTION' }],
    });
  });
});
