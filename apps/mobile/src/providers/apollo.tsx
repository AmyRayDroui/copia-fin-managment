import { ApolloProvider } from '@apollo/client/react';
import { useAuth } from '@clerk/expo';
import { uploadImport, type UploadFn } from '@hl/ingestion/client';
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { API_URL } from '../config';
import { createApolloClient } from '../lib/apollo/client';
import { onResume } from '../lib/live/handlers';
import { SessionContext } from './session';

/** Apollo client authenticated with the Clerk session token (HTTP header and WS connectionParams). */
export function ClerkApolloProvider({ children }: { children: ReactNode }) {
  const { getToken, isSignedIn, isLoaded, signOut } = useAuth();
  const latest = useRef(getToken);
  latest.current = getToken;
  const client = useMemo(() => {
    const created: ReturnType<typeof createApolloClient> = createApolloClient({
      apiUrl: API_URL,
      getToken: () => latest.current(),
      // Events missed while the socket was down: refetch what they would have refreshed.
      onReconnect: () => onResume(created),
    });
    return created;
  }, []);

  const upload = useCallback<UploadFn>(
    (input) =>
      uploadImport(input, {
        apiUrl: API_URL,
        getToken: () => latest.current(),
      }),
    [],
  );

  const signedIn = Boolean(isSignedIn);
  // Another user's data must never show after signing out and in.
  useEffect(() => {
    if (isLoaded && !signedIn) void client.clearStore();
  }, [client, isLoaded, signedIn]);

  if (!isLoaded) return null;
  return (
    <SessionContext value={{ signedIn, signOut: () => signOut(), upload }}>
      <ApolloProvider client={client}>{children}</ApolloProvider>
    </SessionContext>
  );
}
