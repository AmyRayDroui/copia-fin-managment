'use client';

// DEV/TEST ONLY. Loaded by the root layout solely when NODE_ENV !== 'production' and
// NEXT_PUBLIC_HL_DEMO=1; production builds never bundle it (README "Demo mode").
import { ApolloProvider } from '@apollo/client/react';
import { useState, type ReactNode } from 'react';
import { createApolloClient } from '../lib/apollo/client';
import { createDemoLink } from '../lib/demo/link';
import { SessionContext } from './session';

export function DemoProviders({ children }: { children: ReactNode }) {
  const [client] = useState(() =>
    createApolloClient({
      getToken: async () => null,
      link: createDemoLink(),
    }),
  );
  return (
    <SessionContext value={{ signedIn: true }}>
      <ApolloProvider client={client}>{children}</ApolloProvider>
    </SessionContext>
  );
}
