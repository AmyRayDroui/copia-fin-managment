import { ApolloClient, ApolloLink, HttpLink, split } from '@apollo/client';
import { SetContextLink } from '@apollo/client/link/context';
import { GraphQLWsLink } from '@apollo/client/link/subscriptions';
import { getMainDefinition } from '@apollo/client/utilities';
import type { DocumentNode } from 'graphql';
import { createClient } from 'graphql-ws';
import { createCache } from './cache';

/** Where the Clerk session token comes from (`null` when signed out). */
export type GetToken = () => Promise<string | null>;

export const DEFAULT_API_URL = 'http://localhost:4000';

/** API base URL -> its HTTP and WebSocket GraphQL endpoints (same path, scheme swapped for WS). */
export function graphqlEndpoints(apiUrl: string = DEFAULT_API_URL) {
  const http = `${apiUrl.replace(/\/+$/, '')}/graphql`;
  return { http, ws: http.replace(/^http/, 'ws') };
}

/** `Authorization` header, or nothing when there is no token. */
export async function authorization(
  getToken: GetToken,
): Promise<{ authorization: string } | Record<string, never>> {
  const token = await getToken();
  return token ? { authorization: `Bearer ${token}` } : {};
}

export function isSubscription(query: DocumentNode): boolean {
  const definition = getMainDefinition(query);
  return (
    definition.kind === 'OperationDefinition' &&
    definition.operation === 'subscription'
  );
}

/**
 * graphql-ws fires `connected` for the first connection and again after every automatic reconnect.
 * Events published while the socket was down are lost, so a reconnect must refetch what they cover.
 */
export function reconnectTracker(onReconnect: (() => void) | undefined) {
  let connectedBefore = false;
  return () => {
    if (connectedBefore) onReconnect?.();
    connectedBefore = true;
  };
}

export interface CreateClientOptions {
  apiUrl?: string | undefined;
  getToken: GetToken;
  /** Replaces the network entirely (tests and the dev-only demo mode). */
  link?: ApolloLink;
  /** Called when the subscription socket is re-established after a drop. */
  onReconnect?: () => void;
  /** Tests only: React Native provides a global `WebSocket`, Node 20 does not. */
  webSocketImpl?: unknown;
}

/**
 * Queries and mutations go over HTTP; subscriptions over graphql-ws. Both carry the Clerk token:
 * as a header on HTTP, in `connectionParams` on the socket (the API verifies it on connect).
 * The socket is lazy: nothing connects until the first subscription is started, and it closes when
 * the last one is disposed (the live controller does that while the app is in the background).
 */
export function createApolloClient(options: CreateClientOptions) {
  const { http, ws } = graphqlEndpoints(options.apiUrl);
  const { getToken } = options;
  let link = options.link;
  if (!link) {
    const httpChain = new SetContextLink(async ({ headers }) => ({
      headers: { ...headers, ...(await authorization(getToken)) },
    })).concat(new HttpLink({ uri: http }));
    link = split(
      ({ query }) => isSubscription(query),
      new GraphQLWsLink(
        createClient({
          url: ws,
          connectionParams: () => authorization(getToken),
          // Keep trying (exponential backoff is graphql-ws's default); the token is
          // re-read by `connectionParams` on every attempt, so an expired one is renewed.
          retryAttempts: Infinity,
          on: { connected: reconnectTracker(options.onReconnect) },
          ...(options.webSocketImpl
            ? { webSocketImpl: options.webSocketImpl }
            : {}),
        }),
      ),
      httpChain,
    );
  }
  return new ApolloClient({ link, cache: createCache() });
}
