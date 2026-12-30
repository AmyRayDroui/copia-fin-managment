import { ApolloLink } from '@apollo/client';
import { Observable } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { createApolloClient } from '../apollo/client';
import { startSubscriptions } from './subscribe';

/** A link whose subscriptions the test can push events into and watch being disposed. */
function fakeServer() {
  const open = new Map<string, Set<(v: unknown) => void>>();
  const link = new ApolloLink(
    (operation) =>
      new Observable((subscriber) => {
        const name = operation.operationName!;
        const push = (data: unknown) => subscriber.next({ data } as never);
        (open.get(name) ?? open.set(name, new Set()).get(name)!).add(push);
        return () => open.get(name)!.delete(push);
      }),
  );
  return {
    link,
    open: (name: string) => open.get(name)?.size ?? 0,
    publish: (name: string, field: string) =>
      open
        .get(name)
        ?.forEach((push) =>
          push({ [field]: { __typename: 'X', changed: true, count: 1 } }),
        ),
  };
}

describe('startSubscriptions', () => {
  it('opens the subscriptions, refetches on events and closes them on dispose', () => {
    const server = fakeServer();
    const client = createApolloClient({
      getToken: async () => null,
      link: server.link,
    });
    const refetch = vi
      .spyOn(client, 'refetchQueries')
      .mockReturnValue(undefined as never);

    const stop = startSubscriptions(client);
    expect(server.open('TransactionsChanged')).toBe(1);
    expect(server.open('SummaryChanged')).toBe(1);

    server.publish('TransactionsChanged', 'transactionsChanged');
    expect(refetch).toHaveBeenCalledTimes(1);
    server.publish('SummaryChanged', 'summaryChanged');
    expect(refetch).toHaveBeenCalledTimes(2);
    server.publish('BillsChanged', 'billsChanged');
    expect(refetch).toHaveBeenCalledTimes(3);
    server.publish('ImportProgress', 'importProgress');
    expect(server.open('ImportProgress')).toBe(1);

    stop();
    expect(server.open('TransactionsChanged')).toBe(0);
    expect(server.open('SummaryChanged')).toBe(0);
    expect(server.open('BillsChanged')).toBe(0);
    expect(server.open('ImportProgress')).toBe(0);
  });

  it('survives a subscription error (the socket retries by itself)', () => {
    const failing = new ApolloLink(
      () =>
        new Observable((subscriber) => {
          subscriber.error(new Error('rejected'));
        }),
    );
    const client = createApolloClient({
      getToken: async () => null,
      link: failing,
    });
    expect(() => startSubscriptions(client)()).not.toThrow();
  });
});
