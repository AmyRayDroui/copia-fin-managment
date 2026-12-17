import { ClerkProvider } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import type { ReactNode } from 'react';
import { CLERK_PUBLISHABLE_KEY } from '../config';
import { ClerkApolloProvider } from './apollo';

/** Clerk auth (session token kept in the platform secure store) + the authenticated Apollo client. */
export function ClerkRoot({ children }: { children: ReactNode }) {
  return (
    <ClerkProvider
      publishableKey={CLERK_PUBLISHABLE_KEY}
      {...(tokenCache ? { tokenCache } : {})}
    >
      <ClerkApolloProvider>{children}</ClerkApolloProvider>
    </ClerkProvider>
  );
}
