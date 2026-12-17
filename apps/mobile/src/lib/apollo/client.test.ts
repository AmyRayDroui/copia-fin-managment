import { gql } from '@apollo/client';
import { MeDocument } from '@hl/identity/client';
import { TransactionsChangedDocument } from '@hl/ledger/client';
import { describe, expect, it, vi } from 'vitest';
import {
  authorization,
  createApolloClient,
  DEFAULT_API_URL,
  graphqlEndpoints,
  isSubscription,
  reconnectTracker,
} from './client';

/** A minimal WebSocket for graphql-ws (React Native has a global one; Node 20 does not). */
class FakeSocket {
  static instances: FakeSocket[] = [];
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readonly sent: { type: string; payload?: Record<string, unknown> }[] = [];
  closed = false;
  readyState = 1;
  protocol = 'graphql-transport-ws';
  onopen: (() => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.instances.push(this);
    queueMicrotask(() => this.onopen?.());
  }
  send(data: string) {
    const message = JSON.parse(data) as FakeSocket['sent'][number];
    this.sent.push(message);
    if (message.type === 'connection_init')
      queueMicrotask(() =>
        this.onmessage?.({ data: JSON.stringify({ type: 'connection_ack' }) }),
      );
  }
  close(code = 1000, reason = '') {
    this.closed = true;
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}
const tick = () => new Promise((r) => setTimeout(r, 5));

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
      webSocketImpl: FakeSocket,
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
    await createApolloClient({
      getToken: async () => null,
      webSocketImpl: FakeSocket,
    }).query({ query: MeDocument });
    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(new Headers(init.headers).has('authorization')).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe('subscriptions', () => {
  it('open a socket carrying the token in connectionParams and close it when disposed', async () => {
    FakeSocket.instances.length = 0;
    const client = createApolloClient({
      apiUrl: 'https://api.test',
      getToken: async () => 'clerk-token',
      webSocketImpl: FakeSocket,
    });
    expect(FakeSocket.instances).toHaveLength(0); // lazy: nothing connects yet
    const subscription = client
      .subscribe({ query: TransactionsChangedDocument })
      .subscribe({});
    await tick();
    const [socket] = FakeSocket.instances;
    expect(socket!.url).toBe('wss://api.test/graphql');
    expect(socket!.sent[0]).toEqual({
      type: 'connection_init',
      payload: { authorization: 'Bearer clerk-token' },
    });
    subscription.unsubscribe();
    await tick();
    expect(socket!.closed).toBe(true); // background = no socket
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
