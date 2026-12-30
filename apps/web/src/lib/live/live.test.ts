import type { ImportEvent } from '@hl/ingestion/client';
import { describe, expect, it, vi } from 'vitest';
import {
  onBillsChanged,
  onImportProgress,
  onNetWorthChanged,
  onReconnect,
  onSummaryChanged,
  onTransactionsChanged,
  type LiveClient,
} from './handlers';
import { importToast } from './import-toast';
import { catalogs } from '../../testing/render';

const ALL = ['Transactions', 'MonthSummary', 'Budgets', 'ImportJobs'];

function fakeClient(known = true, active: string[] = ALL) {
  const evict = vi.fn();
  const refetch = vi.fn();
  const modify = vi.fn<LiveClient['cache']['modify']>(() => known);
  const client: LiveClient = {
    getObservableQueries: () =>
      new Set(active.map((queryName) => ({ queryName }))),
    refetchQueries: (o) => {
      o.updateCache?.({ evict });
      refetch(o.include);
    },
    cache: { identify: ({ id }) => `ImportJob:${id}`, modify },
  };
  return { client, evict, refetch, modify };
}

const event = (over: Partial<ImportEvent> = {}): ImportEvent => ({
  importJobId: 'j1',
  event: 'progress',
  total: 10,
  inserted: 4,
  duplicates: 1,
  failed: 0,
  error: null,
  ...over,
});

describe('cache updates from subscriptions', () => {
  it('transactionsChanged refreshes whatever is worked out from the rows', () => {
    const { client, evict, refetch } = fakeClient();
    onTransactionsChanged(client);
    expect(evict.mock.calls.map(([o]) => o.fieldName)).toEqual([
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
    expect(refetch).toHaveBeenCalledWith([
      'Transactions',
      'MonthSummary',
      'Budgets',
    ]);
  });

  it('summaryChanged refreshes only the dashboard queries', () => {
    const { client, evict, refetch } = fakeClient();
    onSummaryChanged(client);
    expect(evict.mock.calls.map(([o]) => o.fieldName)).toEqual([
      'monthSummary',
      'yearSummary',
      'budgets',
    ]);
    expect(refetch).toHaveBeenCalledWith(['MonthSummary', 'Budgets']);
  });

  it('billsChanged refreshes the bills and nothing else', () => {
    const { client, evict, refetch } = fakeClient(true, [
      'BillOccurrences',
      'Transactions',
    ]);
    onBillsChanged(client);
    expect(evict.mock.calls.map(([o]) => o.fieldName)).toEqual([
      'bills',
      'billOccurrences',
      'billSuggestions',
    ]);
    expect(refetch).toHaveBeenCalledWith(['BillOccurrences']);
  });

  it('onNetWorthChanged refreshes balances, holdings and goals, not the ledger', () => {
    const { client, refetch } = fakeClient(true, [
      'Goals',
      'Holdings',
      'Transactions',
    ]);
    onNetWorthChanged(client);
    expect(refetch).toHaveBeenCalledWith(['Holdings', 'Goals']);
  });

  it('a reconnect refetches everything live, import history included', () => {
    const { client, refetch } = fakeClient();
    onReconnect(client);
    expect(refetch.mock.calls.map(([i]) => i)).toEqual([
      ['Transactions', 'MonthSummary', 'Budgets'],
      ['ImportJobs'],
    ]);
  });
});

describe('refetching only what is mounted', () => {
  it('still evicts everything, but only refetches the queries on screen', () => {
    const { client, evict, refetch } = fakeClient(true, ['Budgets']);
    onTransactionsChanged(client);
    expect(evict).toHaveBeenCalledTimes(9);
    expect(refetch).toHaveBeenCalledWith(['Budgets']);
  });

  it('import history is refetched only while the import page is open', () => {
    const closed = fakeClient(true, []);
    onImportProgress(closed.client, event({ event: 'completed' }), vi.fn());
    expect(closed.refetch).toHaveBeenCalledWith([]);
    const open = fakeClient(true, ['ImportJobs']);
    onImportProgress(open.client, event({ event: 'completed' }), vi.fn());
    expect(open.refetch).toHaveBeenCalledWith(['ImportJobs']);
  });
});

describe('onImportProgress', () => {
  it('updates the cached job in place and stays quiet while it is running', () => {
    const { client, modify, refetch } = fakeClient();
    const notify = vi.fn();
    onImportProgress(client, event(), notify);
    const { id, fields } = modify.mock.calls[0]![0];
    expect(id).toBe('ImportJob:j1');
    expect(fields['status']!('queued')).toBe('processing');
    expect(fields['inserted']!(0)).toBe(4);
    expect(refetch).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('keeps old values for fields the event leaves out', () => {
    const { client, modify } = fakeClient();
    onImportProgress(
      client,
      event({ event: 'started', total: null, inserted: null }),
      vi.fn(),
    );
    const { fields } = modify.mock.calls[0]![0];
    expect(fields['total']!(7)).toBe(7);
    expect(fields['status']!('queued')).toBe('processing');
  });

  it('refetches the list for a job the cache does not know', () => {
    const { client, refetch } = fakeClient(false);
    onImportProgress(client, event({ event: 'started' }), vi.fn());
    expect(refetch).toHaveBeenCalledWith(['ImportJobs']);
  });

  it('completed: refetches (for the error report) and notifies success', () => {
    const { client, refetch } = fakeClient();
    const notify = vi.fn();
    const e = event({ event: 'completed' });
    onImportProgress(client, e, notify);
    expect(refetch).toHaveBeenCalledWith(['ImportJobs']);
    expect(notify).toHaveBeenCalledWith({ kind: 'success', event: e });
  });

  it('failed: notifies an error', () => {
    const { client } = fakeClient();
    const notify = vi.fn();
    const e = event({ event: 'failed', error: 'IMPORT_PROCESSING_FAILED' });
    onImportProgress(client, e, notify);
    expect(notify).toHaveBeenCalledWith({ kind: 'error', event: e });
  });

  it('ignores events it does not know', () => {
    const { client, modify } = fakeClient();
    onImportProgress(client, event({ event: 'mystery' }), vi.fn());
    expect(modify).not.toHaveBeenCalled();
  });
});

describe('importToast', () => {
  const t = (locale: 'en' | 'he') => {
    const messages = catalogs[locale] as Record<string, unknown>;
    const lookup = (key: string) =>
      key
        .split('.')
        .reduce<unknown>(
          (n, p) => (n as Record<string, unknown> | undefined)?.[p],
          messages,
        );
    const fn = ((key: string, values: Record<string, string | number> = {}) =>
      String(lookup(key)).replace(/\{(\w+)\}/g, (_, k: string) =>
        String(values[k]),
      )) as Parameters<typeof importToast>[1];
    fn.has = (key) => typeof lookup(key) === 'string';
    return fn;
  };

  it.each(['en', 'he'] as const)(
    'success message carries the counts (%s)',
    (locale) => {
      const out = importToast(
        {
          kind: 'success',
          event: event({
            event: 'completed',
            inserted: 8,
            duplicates: 1,
            failed: 2,
          }),
        },
        t(locale),
      );
      expect(out.kind).toBe('success');
      expect(out.message).toContain('8');
      expect(out.message).toContain('2');
      expect(out.message).not.toContain('{');
    },
  );

  it('failure message uses the translated reason, or a generic one for an unknown code', () => {
    const known = importToast(
      {
        kind: 'error',
        event: event({ event: 'failed', error: 'IMPORT_PROCESSING_FAILED' }),
      },
      t('en'),
    );
    expect(known.message).toContain('The file could not be processed.');
    const unknown = importToast(
      { kind: 'error', event: event({ event: 'failed', error: 'WAT' }) },
      t('en'),
    );
    expect(unknown.message).toContain('Something went wrong');
    const none = importToast(
      { kind: 'error', event: event({ event: 'failed', error: null }) },
      t('en'),
    );
    expect(none.message).toContain('Something went wrong');
  });
});
