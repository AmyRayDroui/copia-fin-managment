import type { ImportProgressSubscription } from '@hl/ingestion/client';

export type ImportEvent = ImportProgressSubscription['importProgress'];

/** The slice of `ApolloClient` the handlers use (so tests can pass a fake). */
export interface LiveClient {
  getObservableQueries(
    include: 'active',
  ): Set<{ queryName?: string | undefined }>;
  refetchQueries(options: {
    updateCache?: (cache: { evict(o: { fieldName: string }): unknown }) => void;
    include: string[];
  }): unknown;
  cache: {
    identify(o: { __typename: string; id: string }): string | undefined;
    modify(o: {
      id?: string;
      fields: Record<string, (value: unknown) => unknown>;
    }): boolean;
  };
}

// Operation names (queries the UI runs) and the root fields they cache.
const TRANSACTIONS = {
  fields: [
    'transactions',
    'drafts',
    'suggestions',
    'monthSummary',
    'yearSummary',
    'budgets',
    'accountBalances',
    'netWorth',
    'goals',
  ],
};
const SUMMARY = { fields: ['monthSummary', 'yearSummary', 'budgets'] };
const BILLS = { fields: ['bills', 'billOccurrences', 'billSuggestions'] };
const NET_WORTH = {
  fields: ['accounts', 'accountBalances', 'holdings', 'netWorth', 'goals'],
};
const EVERYTHING = {
  fields: [
    ...new Set([...TRANSACTIONS.fields, ...BILLS.fields, ...NET_WORTH.fields]),
  ],
};
const OPERATIONS: Record<string, string> = {
  transactions: 'Transactions',
  drafts: 'Drafts',
  suggestions: 'Suggestions',
  monthSummary: 'MonthSummary',
  yearSummary: 'YearSummary',
  budgets: 'Budgets',
  bills: 'Bills',
  billOccurrences: 'BillOccurrences',
  billSuggestions: 'BillSuggestions',
  accounts: 'Accounts',
  accountBalances: 'AccountBalances',
  holdings: 'Holdings',
  netWorth: 'NetWorth',
  goals: 'Goals',
};

/** Names of the queries currently mounted (asking Apollo to refetch an unmounted one only warns). */
const activeNames = (client: LiveClient) =>
  new Set([...client.getObservableQueries('active')].map((q) => q.queryName));

const onScreen = (client: LiveClient, names: string[]) => {
  const active = activeNames(client);
  return names.filter((n) => active.has(n));
};

/**
 * Drop the cached results of these root fields, so a screen that opens later fetches fresh data,
 * and refetch the ones on screen now.
 */
function refresh(client: LiveClient, { fields }: { fields: string[] }) {
  void client.refetchQueries({
    updateCache: (cache) =>
      fields.forEach((fieldName) => cache.evict({ fieldName })),
    include: onScreen(
      client,
      fields.map((f) => OPERATIONS[f]!),
    ),
  });
}

/** New / changed / removed transactions: the ledger, the month summary and the budgets move. */
export const onTransactionsChanged = (client: LiveClient) =>
  refresh(client, TRANSACTIONS);

/** Another service recomputed the summary: the dashboard refetches. */
export const onSummaryChanged = (client: LiveClient) =>
  refresh(client, SUMMARY);

/** Bills or their payments changed (the worker says so after every ledger change, too). */
export const onBillsChanged = (client: LiveClient) => refresh(client, BILLS);

/** An opening balance, a value or a goal changed here. */
export const onNetWorthChanged = (client: LiveClient) =>
  refresh(client, NET_WORTH);

/** After a socket reconnect, whatever was published meanwhile is lost: refetch everything live. */
export function onReconnect(client: LiveClient) {
  refresh(client, EVERYTHING);
  void client.refetchQueries({ include: onScreen(client, ['ImportJobs']) });
}

const STATUS: Record<string, string> = {
  started: 'processing',
  progress: 'processing',
  completed: 'completed',
  failed: 'failed',
};

export const isFinished = (event: string) =>
  event === 'completed' || event === 'failed';

/**
 * Keeps the cached ImportJob in step with the progress event (the import page reads it). A job the
 * cache doesn't know yet, and any final event (the error report only comes with the job), refetch
 * the list. `notify` is called once per finished import, with success or failure.
 */
export function onImportProgress(
  client: LiveClient,
  event: ImportEvent,
  notify: (n: { kind: 'success' | 'error'; event: ImportEvent }) => void,
) {
  const status = STATUS[event.event];
  if (!status) return;
  const id = client.cache.identify({
    __typename: 'ImportJob',
    id: event.importJobId,
  });
  const keep =
    <T>(next: T | null | undefined) =>
    (old: unknown) =>
      next ?? old;
  const known = client.cache.modify({
    ...(id ? { id } : {}),
    fields: {
      status: () => status,
      total: keep(event.total),
      inserted: keep(event.inserted),
      duplicates: keep(event.duplicates),
      failed: keep(event.failed),
      error: keep(event.error),
    },
  });
  if (!known || isFinished(event.event))
    void client.refetchQueries({ include: onScreen(client, ['ImportJobs']) });
  if (isFinished(event.event))
    notify({
      kind: event.event === 'completed' ? 'success' : 'error',
      event,
    });
}
