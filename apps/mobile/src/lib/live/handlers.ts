import {
  applyImportProgress,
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

// Operation names (queries the screens run) and the root fields they cache.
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
    ...new Set([
      ...TRANSACTIONS.fields,
      ...BILLS.fields,
      ...NET_WORTH.fields,
      'importJobs',
    ]),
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
  importJobs: 'ImportJobs',
};

/** Names of the queries currently mounted (asking Apollo to refetch an unmounted one only warns). */
const activeNames = (client: LiveClient) =>
  new Set([...client.getObservableQueries('active')].map((q) => q.queryName));

/**
 * Drop the cached results of these root fields, so a screen that opens later fetches fresh data,
 * and refetch the ones on screen now.
 */
function refresh(client: LiveClient, { fields }: { fields: string[] }) {
  const active = activeNames(client);
  void client.refetchQueries({
    updateCache: (cache) =>
      fields.forEach((fieldName) => cache.evict({ fieldName })),
    include: fields.map((f) => OPERATIONS[f]!).filter((n) => active.has(n)),
  });
}

/** New / changed / removed transactions: the ledger, the month summary and the budgets move. */
export const onTransactionsChanged = (client: LiveClient) =>
  refresh(client, TRANSACTIONS);

/** Another service recomputed the summary: the dashboard refetches. */
export const onSummaryChanged = (client: LiveClient) =>
  refresh(client, SUMMARY);

/** An opening balance, a value or a goal changed here. */
export const onNetWorthChanged = (client: LiveClient) =>
  refresh(client, NET_WORTH);

/** Bills or their payments changed (the worker says so after every ledger change, too). */
export const onBillsChanged = (client: LiveClient) => refresh(client, BILLS);

/** The import screen follows along; the rows themselves come with a transactions event. */
export function onImportProgress(client: LiveClient, event: ImportEvent) {
  if (applyImportProgress(client.cache, event))
    void client.refetchQueries({
      include: ['ImportJobs'].filter((n) => activeNames(client).has(n)),
    });
}

/**
 * After the socket was down (a drop, or the whole time the app was in the background) whatever was
 * published meanwhile is lost: refetch everything live.
 */
export const onResume = (client: LiveClient) => refresh(client, EVERYTHING);
