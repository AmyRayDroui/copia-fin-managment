'use client';

// DEV/TEST ONLY. Loaded by the root layout solely when NODE_ENV !== 'production' and
// NEXT_PUBLIC_HL_DEMO=1; production builds never bundle it (README "Demo mode").
import { ApolloProvider } from '@apollo/client/react';
import { useState, type ReactNode } from 'react';
import { createApolloClient } from '../lib/apollo/client';
import { createDemoBackend } from '../lib/demo/backend';
import { createDemoLink } from '../lib/demo/link';
import { SessionContext, UploadContext } from './session';

export function DemoProviders({ children }: { children: ReactNode }) {
  const [demo] = useState(() => {
    const backend = createDemoBackend();
    const client = createApolloClient({
      getToken: async () => null,
      link: createDemoLink(250, backend),
    });
    return { client, upload: backend.upload };
  });
  return (
    <SessionContext value={{ signedIn: true }}>
      <UploadContext value={demo.upload}>
        <ApolloProvider client={demo.client}>{children}</ApolloProvider>
      </UploadContext>
    </SessionContext>
  );
}
