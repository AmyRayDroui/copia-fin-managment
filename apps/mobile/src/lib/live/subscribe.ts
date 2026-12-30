import type { ApolloClient } from '@apollo/client';
import { BillsChangedDocument } from '@hl/bills/client';
import { ImportProgressDocument } from '@hl/ingestion/client';
import { SummaryChangedDocument } from '@hl/insights/client';
import { TransactionsChangedDocument } from '@hl/ledger/client';
import {
  onBillsChanged,
  onImportProgress,
  onSummaryChanged,
  onTransactionsChanged,
} from './handlers';

/**
 * Opens the realtime subscriptions and returns what closes them. With graphql-ws's lazy socket,
 * disposing the last subscription also closes the connection.
 */
export function startSubscriptions(client: ApolloClient): () => void {
  const subscriptions = [
    client
      .subscribe({ query: TransactionsChangedDocument })
      .subscribe({ next: () => onTransactionsChanged(client), error: noop }),
    client
      .subscribe({ query: SummaryChangedDocument })
      .subscribe({ next: () => onSummaryChanged(client), error: noop }),
    client
      .subscribe({ query: BillsChangedDocument })
      .subscribe({ next: () => onBillsChanged(client), error: noop }),
    client.subscribe({ query: ImportProgressDocument }).subscribe({
      next: ({ data }) => data && onImportProgress(client, data.importProgress),
      error: noop,
    }),
  ];
  return () => subscriptions.forEach((s) => s.unsubscribe());
}

// The socket retries by itself; an error here (e.g. a rejected token) just ends this subscription.
const noop = () => {};
