import {
  applyImportProgress,
  isFinished,
  type ImportEvent,
  type JobCache,
} from '@hl/ingestion/client';

/** The slice of `ApolloClient` the handlers use (so tests can pass a fake). */
export interface LiveClient {
  getObservableQueries(
    include: 'active',
  ): Set<{ queryName?: string | undefined }>;
  refetchQueries(options: {
    updateCache?: (cache: { evict(o: { fieldName: string }): unknown }) => void;
    include: string[];
  }): unknown;
  cache: JobCache;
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

/** The import page follows along; `notify` is called once per finished import. */
export function onImportProgress(
  client: LiveClient,
  event: ImportEvent,
  notify: (n: { kind: 'success' | 'error'; event: ImportEvent }) => void,
) {
  if (applyImportProgress(client.cache, event))
    void client.refetchQueries({ include: onScreen(client, ['ImportJobs']) });
  if (isFinished(event.event))
    notify({
      kind: event.event === 'completed' ? 'success' : 'error',
      event,
    });
}
