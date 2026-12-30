import { describe, expect, it, vi } from 'vitest';
import {
  onImportProgress,
  onNetWorthChanged,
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
    cache: {
      identify: ({ id }) => id,
      modify: ({ id }) => id === 'known',
    },
  };
  return { client, evicted, refetchQueries };
}

describe('live handlers', () => {
  it('a transactions event evicts what is worked out from the rows, and refetches what is on screen', () => {
    const { client, evicted, refetchQueries } = fakeClient([
      'MonthSummary',
      'Transactions',
      'Categories',
    ]);
    onTransactionsChanged(client);
    expect(evicted).toEqual([
      'transactions',
      'drafts',
      'suggestions',
      'monthSummary',
      'yearSummary',
      'budgets',
      'accountBalances',
      'netWorth',
      'goals',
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
    expect(evicted).toEqual(['monthSummary', 'yearSummary', 'budgets']);
    expect(refetchQueries.mock.calls[0]![0].include).toEqual([
      'MonthSummary',
      'Budgets',
    ]);
  });

  it('a net worth or goal change here leaves the ledger alone', () => {
    const { client, refetchQueries } = fakeClient(['Goals', 'Transactions']);
    onNetWorthChanged(client);
    expect(refetchQueries.mock.calls[0]![0].include).toEqual(['Goals']);
  });

  it('coming back to the foreground refreshes everything live', () => {
    const { client, evicted, refetchQueries } = fakeClient(['Budgets']);
    onResume(client);
    expect(evicted).toEqual([
      'transactions',
      'drafts',
      'suggestions',
      'monthSummary',
      'yearSummary',
      'budgets',
      'accountBalances',
      'netWorth',
      'goals',
      'bills',
      'billOccurrences',
      'billSuggestions',
      'accounts',
      'holdings',
      'importJobs',
    ]);
    expect(refetchQueries.mock.calls[0]![0].include).toEqual(['Budgets']);
  });

  it('refetches nothing (but still evicts) when no query is mounted', () => {
    const { client, evicted, refetchQueries } = fakeClient([]);
    onTransactionsChanged(client);
    expect(evicted).toHaveLength(9);
    expect(refetchQueries.mock.calls[0]![0].include).toEqual([]);
  });

  it('an import event fetches the list only on its screen, and only when needed', () => {
    const event = (importJobId: string, name: string) => ({
      importJobId,
      event: name,
      total: 2,
      inserted: 1,
      duplicates: 0,
      failed: 0,
      error: null,
    });
    const { client, refetchQueries } = fakeClient(['ImportJobs']);
    onImportProgress(client, event('known', 'progress'));
    expect(refetchQueries).not.toHaveBeenCalled();
    onImportProgress(client, event('known', 'completed'));
    onImportProgress(client, event('new', 'started'));
    expect(refetchQueries.mock.calls).toEqual([
      [{ include: ['ImportJobs'] }],
      [{ include: ['ImportJobs'] }],
    ]);
    const elsewhere = fakeClient(['Transactions']);
    onImportProgress(elsewhere.client, event('new', 'completed'));
    expect(elsewhere.refetchQueries).toHaveBeenCalledWith({ include: [] });
  });
});
