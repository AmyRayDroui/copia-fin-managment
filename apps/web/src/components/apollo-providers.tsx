'use client';

import { useAuth } from '@clerk/nextjs';
import { ApolloProvider } from '@apollo/client/react';
import { useCallback, useMemo, useRef, type ReactNode } from 'react';
import { downloadCsv, type ExportFn } from '../features/exports/lib/download';
import type { UploadFn } from '../features/ingestion/lib/upload';
import { createApolloClient } from '../lib/apollo/client';
import { uploadImport } from '../features/ingestion/lib/upload';
import { onReconnect } from '../lib/live/handlers';
import { ExportContext, SessionContext, UploadContext } from './session';

/** Apollo client authenticated with the Clerk session token (HTTP header and WS connectionParams). */
export function ClerkApolloProvider({ children }: { children: ReactNode }) {
  const { getToken, isSignedIn } = useAuth();
  const latest = useRef(getToken);
  latest.current = getToken;
  const client = useMemo(() => {
    const created: ReturnType<typeof createApolloClient> = createApolloClient({
      apiUrl: process.env.NEXT_PUBLIC_API_URL,
      getToken: () => latest.current(),
      // Events missed while the socket was down: refetch what they would have refreshed.
      onReconnect: () => onReconnect(created),
    });
    return created;
  }, []);
  const upload = useCallback<UploadFn>(
    (input) =>
      uploadImport(input, {
        apiUrl: process.env.NEXT_PUBLIC_API_URL,
        getToken: () => latest.current(),
      }),
    [],
  );
  const exportCsv = useCallback<ExportFn>(
    (input) =>
      downloadCsv(input, {
        apiUrl: process.env.NEXT_PUBLIC_API_URL,
        getToken: () => latest.current(),
      }),
    [],
  );
  return (
    <SessionContext value={{ signedIn: Boolean(isSignedIn) }}>
      <UploadContext value={upload}>
        <ExportContext value={exportCsv}>
          <ApolloProvider client={client}>{children}</ApolloProvider>
        </ExportContext>
      </UploadContext>
    </SessionContext>
  );
}
