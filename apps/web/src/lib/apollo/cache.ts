import { InMemoryCache } from '@apollo/client';
import { mergeConnection, type Connection } from './connection';

/**
 * One list per filter (`first`/`after` are not part of the key), so `fetchMore` grows the list the
 * UI reads and a different filter is a different list.
 */
export function createCache() {
  return new InMemoryCache({
    typePolicies: {
      Query: {
        fields: {
          transactions: {
            keyArgs: ['filter'],
            merge: (existing, incoming, { args }) =>
              mergeConnection(
                existing as Connection | undefined,
                incoming as Connection,
                args?.['after'] as string | null | undefined,
              ),
          },
        },
      },
    },
  });
}
