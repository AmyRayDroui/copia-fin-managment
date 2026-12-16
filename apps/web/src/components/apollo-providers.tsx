'use client';

import { useAuth } from '@clerk/nextjs';
import { ApolloProvider } from '@apollo/client/react';
import { useMemo, useRef, type ReactNode } from 'react';
import { createApolloClient } from '../lib/apollo/client';
import { SessionContext } from './session';

/** Apollo client authenticated with the Clerk session token (HTTP header and WS connectionParams). */
export function ClerkApolloProvider({ children }: { children: ReactNode }) {
  const { getToken, isSignedIn } = useAuth();
  const latest = useRef(getToken);
  latest.current = getToken;
  const client = useMemo(
    () =>
      createApolloClient({
        apiUrl: process.env.NEXT_PUBLIC_API_URL,
        getToken: () => latest.current(),
      }),
    [],
  );
  return (
    <SessionContext value={{ signedIn: Boolean(isSignedIn) }}>
      <ApolloProvider client={client}>{children}</ApolloProvider>
    </SessionContext>
  );
}
