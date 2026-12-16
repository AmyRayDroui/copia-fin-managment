import { gql } from '@apollo/client';
import { MeDocument } from '@hl/identity/client';
import { describe, expect, it, vi } from 'vitest';
import {
  authorization,
  createApolloClient,
  DEFAULT_API_URL,
  graphqlEndpoints,
  isSubscription,
  reconnectTracker,
} from './client';

describe('graphqlEndpoints', () => {
  it('derives HTTP and WS endpoints from the API URL', () => {
    expect(graphqlEndpoints('https://api.example.test/')).toEqual({
      http: 'https://api.example.test/graphql',
      ws: 'wss://api.example.test/graphql',
    });
    expect(graphqlEndpoints('http://localhost:4000')).toEqual({
      http: 'http://localhost:4000/graphql',
      ws: 'ws://localhost:4000/graphql',
    });
  });
  it('defaults to the local API', () => {
    expect(graphqlEndpoints().http).toBe(`${DEFAULT_API_URL}/graphql`);
  });
});

describe('authorization', () => {
  it('is a bearer header when there is a token, nothing otherwise', async () => {
    expect(await authorization(async () => 'tok')).toEqual({
      authorization: 'Bearer tok',
    });
    expect(await authorization(async () => null)).toEqual({});
  });
});

describe('isSubscription', () => {
  it('only subscriptions go to the socket', () => {
    expect(
      isSubscription(gql`
        subscription S {
          summaryChanged {
            changed
          }
        }
      `),
    ).toBe(true);
    expect(isSubscription(MeDocument)).toBe(false);
    expect(
      isSubscription(gql`
        mutation M {
          inviteMember {
            token
          }
        }
      `),
    ).toBe(false);
  });
});

describe('createApolloClient', () => {
  it('sends queries over HTTP with the Clerk token', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        data: { me: { __typename: 'User', id: '1', locale: 'en' } },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = createApolloClient({
      apiUrl: 'http://api.test',
      getToken: async () => 'clerk-token',
    });
    const { data } = await client.query({ query: MeDocument });
    expect(data?.me.locale).toBe('en');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('http://api.test/graphql');
    expect(new Headers(init.headers).get('authorization')).toBe(
      'Bearer clerk-token',
    );
    vi.unstubAllGlobals();
  });

  it('omits the header when signed out', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        data: { me: { __typename: 'User', id: '1', locale: 'en' } },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await createApolloClient({ getToken: async () => null }).query({
      query: MeDocument,
    });
    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(new Headers(init.headers).has('authorization')).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe('reconnectTracker', () => {
  it('ignores the first connection and reports every later one', () => {
    const onReconnect = vi.fn();
    const connected = reconnectTracker(onReconnect);
    connected();
    expect(onReconnect).not.toHaveBeenCalled();
    connected();
    connected();
    expect(onReconnect).toHaveBeenCalledTimes(2);
    expect(() => reconnectTracker(undefined)()).not.toThrow();
  });
});
