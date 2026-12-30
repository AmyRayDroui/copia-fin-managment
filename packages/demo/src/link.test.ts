import { ApolloClient, gql, InMemoryCache } from '@apollo/client';
import {
  BudgetsDocument,
  CreateAccountDocument,
  MeDocument,
  TransactionsChangedDocument,
  UpdateLocaleDocument,
} from '@hl/graphql';
import { describe, expect, it, vi } from 'vitest';
import { createDemoBackend } from './backend.js';
import { createDemoLink } from './link.js';

const setup = () => {
  const backend = createDemoBackend();
  const client = new ApolloClient({
    cache: new InMemoryCache(),
    link: createDemoLink(0, backend),
  });
  return { backend, client };
};

describe('demo link', () => {
  it('answers queries and mutations through a real Apollo client', async () => {
    const { client } = setup();
    await client.mutate({
      mutation: UpdateLocaleDocument,
      variables: { locale: 'he' },
    });
    const { data } = await client.query({ query: MeDocument });
    expect(data?.me).toMatchObject({ id: 'demo-user', locale: 'he' });
    const budgets = await client.query({
      query: BudgetsDocument,
      variables: { month: '2026-12' },
    });
    expect(budgets.data?.budgets).toHaveLength(8);
  });

  it('answers with an API error code, and refuses an operation it does not know', async () => {
    const { client } = setup();
    const input = { name: 'Dollars', type: 'bank', currency: 'USD' };
    await expect(
      client.mutate({ mutation: CreateAccountDocument, variables: { input } }),
    ).rejects.toThrow('CURRENCY_MISMATCH');
    await expect(
      client.query({
        query: gql`
          query Nope {
            ping
          }
        `,
      }),
    ).rejects.toThrow(/no data for Nope/);
  });

  it('delivers events until unsubscribed', () => {
    const { client, backend } = setup();
    const next = vi.fn();
    const subscription = client
      .subscribe({ query: TransactionsChangedDocument })
      .subscribe({ next });
    const event = { __typename: 'TransactionsChanged', count: 1 };
    backend.emit('TransactionsChanged', event);
    subscription.unsubscribe();
    backend.emit('TransactionsChanged', event);
    expect(next).toHaveBeenCalledOnce();
  });
});
