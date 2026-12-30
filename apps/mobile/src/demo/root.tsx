// DEV ONLY (loaded by ./enabled.ts): signed in, on the fake in-memory API.
import { ApolloProvider } from '@apollo/client/react';
import { createDemoLink } from '@hl/demo';
import { useState, type ReactNode } from 'react';
import { createApolloClient } from '../lib/apollo/client';
import { SessionContext } from '../providers/session';

export function DemoRoot({ children }: { children: ReactNode }) {
  const [client] = useState(() =>
    createApolloClient({
      getToken: async () => null,
      link: createDemoLink(),
    }),
  );
  return (
    <SessionContext
      value={{ signedIn: true, signOut: async () => {}, canSignOut: false }}
    >
      <ApolloProvider client={client}>{children}</ApolloProvider>
    </SessionContext>
  );
}
