import { describe, expect, it, vi } from 'vitest';
import {
  onResume,
  onSummaryChanged,
  onTransactionsChanged,
  type LiveClient,
} from './handlers';

function fakeClient(active: string[]) {
  const evicted: string[] = [];
  const refetchQueries = vi.fn(
    (o: Parameters<LiveClient['refetchQueries']>[0]) => {
      o.updateCache?.({
        evict: ({ fieldName }) => void evicted.push(fieldName),
      });
    },
  );
  const client: LiveClient = {
    getObservableQueries: () =>
      new Set(active.map((queryName) => ({ queryName }))),
    refetchQueries,
  };
  return { client, evicted, refetchQueries };
}

describe('live handlers', () => {
  it('a transactions event evicts ledger, summary and budgets and refetches what is on screen', () => {
    const { client, evicted, refetchQueries } = fakeClient([
      'MonthSummary',
      'Transactions',
      'Categories',
    ]);
    onTransactionsChanged(client);
    expect(evicted).toEqual([
      'transactions',
      'suggestions',
      'monthSummary',
      'budgets',
    ]);
    expect(refetchQueries.mock.calls[0]![0].include).toEqual([
      'Transactions',
      'MonthSummary',
    ]);
  });

  it('a summary event leaves the ledger alone', () => {
    const { client, evicted, refetchQueries } = fakeClient([
      'Transactions',
      'MonthSummary',
      'Budgets',
    ]);
    onSummaryChanged(client);
    expect(evicted).toEqual(['monthSummary', 'budgets']);
    expect(refetchQueries.mock.calls[0]![0].include).toEqual([
      'MonthSummary',
      'Budgets',
    ]);
  });

  it('coming back to the foreground refreshes everything live', () => {
    const { client, evicted, refetchQueries } = fakeClient(['Budgets']);
    onResume(client);
    expect(evicted).toEqual([
      'transactions',
      'suggestions',
      'monthSummary',
      'budgets',
      'bills',
      'billOccurrences',
      'billSuggestions',
    ]);
    expect(refetchQueries.mock.calls[0]![0].include).toEqual(['Budgets']);
  });

  it('refetches nothing (but still evicts) when no query is mounted', () => {
    const { client, evicted, refetchQueries } = fakeClient([]);
    onTransactionsChanged(client);
    expect(evicted).toHaveLength(4);
    expect(refetchQueries.mock.calls[0]![0].include).toEqual([]);
  });
});
