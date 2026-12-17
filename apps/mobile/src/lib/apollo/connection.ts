/** A Relay-style page: edges carry the cursor they were fetched with. */
export interface Connection {
  edges: readonly { cursor: string }[];
  pageInfo: unknown;
}

/**
 * Apollo `merge` for cursor pagination: a page fetched `after` a cursor is appended to what is
 * cached (without repeating edges already there); a page with no cursor replaces the list, which is
 * what a filter change, a refetch and an eviction all want.
 */
export function mergeConnection<T extends Connection>(
  existing: T | undefined,
  incoming: T,
  after: string | null | undefined,
): T {
  if (!existing || !after) return incoming;
  const seen = new Set(existing.edges.map((e) => e.cursor));
  return {
    ...incoming,
    edges: [
      ...existing.edges,
      ...incoming.edges.filter((e) => !seen.has(e.cursor)),
    ],
  };
}
