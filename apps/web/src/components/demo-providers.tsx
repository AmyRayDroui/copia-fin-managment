'use client';

// DEV/TEST ONLY. Loaded by the root layout solely when NODE_ENV !== 'production' and
// NEXT_PUBLIC_HL_DEMO=1; production builds never bundle it (README "Demo mode").
import { ApolloProvider } from '@apollo/client/react';
import { useTranslations } from 'next-intl';
import { useCallback, useState, type ReactNode } from 'react';
import { createDemoBackend, createDemoLink } from '@hl/demo';
import type { ExportFn } from '../features/exports/lib/download';
import { createApolloClient } from '../lib/apollo/client';
import { ExportContext, SessionContext, UploadContext } from './session';

export function DemoProviders({ children }: { children: ReactNode }) {
  const [demo] = useState(() => {
    const backend = createDemoBackend();
    const client = createApolloClient({
      getToken: async () => null,
      link: createDemoLink(250, backend),
    });
    return { client, upload: backend.upload, exportCsv: backend.exportCsv };
  });
  const t = useTranslations();
  const exportCsv = useCallback<ExportFn>(
    async ({ kind, filter }) =>
      new Blob([await demo.exportCsv(kind, (filter ?? {}) as object, t)]),
    [demo, t],
  );
  return (
    <SessionContext value={{ signedIn: true }}>
      <UploadContext value={demo.upload}>
        <ExportContext value={exportCsv}>
          <ApolloProvider client={demo.client}>{children}</ApolloProvider>
        </ExportContext>
      </UploadContext>
    </SessionContext>
  );
}
