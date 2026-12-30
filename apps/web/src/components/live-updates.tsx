'use client';

import { useSubscription } from '@apollo/client/react';
import { BillsChangedDocument } from '@hl/bills/client';
import { ImportProgressDocument } from '@hl/ingestion/client';
import { SummaryChangedDocument } from '@hl/insights/client';
import { TransactionsChangedDocument } from '@hl/ledger/client';
import { useTranslations } from 'next-intl';
import {
  onBillsChanged,
  onImportProgress,
  onSummaryChanged,
  onTransactionsChanged,
} from '../lib/live/handlers';
import { importToast } from '../lib/live/import-toast';
import { useSession } from './session';
import { useToast } from './toaster';

/**
 * Mounted once (app shell): the realtime subscriptions and what each does to the Apollo cache
 * (lib/live/handlers.ts). The socket reconnects by itself; a reconnect refetches (apollo/client.ts).
 */
export function LiveUpdates() {
  const t = useTranslations();
  const toast = useToast();
  const { signedIn } = useSession();
  const skip = !signedIn;

  useSubscription(TransactionsChangedDocument, {
    skip,
    onData: ({ client }) => onTransactionsChanged(client),
  });
  useSubscription(SummaryChangedDocument, {
    skip,
    onData: ({ client }) => onSummaryChanged(client),
  });
  useSubscription(BillsChangedDocument, {
    skip,
    onData: ({ client }) => onBillsChanged(client),
  });
  useSubscription(ImportProgressDocument, {
    skip,
    onData: ({ client, data }) => {
      const event = data.data?.importProgress;
      if (!event) return;
      onImportProgress(client, event, (n) => {
        const { kind, message } = importToast(n, t);
        toast.push(kind, message);
      });
    },
  });
  return null;
}
