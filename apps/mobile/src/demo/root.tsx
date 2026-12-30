// DEV ONLY (loaded by ./enabled.ts): signed in, on the fake in-memory API.
import { ApolloProvider } from '@apollo/client/react';
import { createDemoBackend, createDemoLink } from '@hl/demo';
import { useState, type ReactNode } from 'react';
import { createApolloClient } from '../lib/apollo/client';
import { SessionContext } from '../providers/session';

export function DemoRoot({ children }: { children: ReactNode }) {
  const [{ client, backend }] = useState(() => {
    const demo = createDemoBackend();
    return {
      backend: demo,
      client: createApolloClient({
        getToken: async () => null,
        link: createDemoLink(undefined, demo),
      }),
    };
  });
  return (
    <SessionContext
      value={{
        signedIn: true,
        signOut: async () => {},
        canSignOut: false,
        upload: backend.upload,
      }}
    >
      <ApolloProvider client={client}>{children}</ApolloProvider>
    </SessionContext>
  );
}
