// DEV ONLY (loaded by ./enabled.ts): signed in, on the fake in-memory API.
import { ApolloProvider } from '@apollo/client/react';
import { useState, type ReactNode } from 'react';
import { createApolloClient } from '../lib/apollo/client';
import { SessionContext } from '../providers/session';
import { createDemoBackend } from './backend';
import { createDemoLink } from './link';

export function DemoRoot({ children }: { children: ReactNode }) {
  const [client] = useState(() =>
    createApolloClient({
      getToken: async () => null,
      link: createDemoLink(250, createDemoBackend()),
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
