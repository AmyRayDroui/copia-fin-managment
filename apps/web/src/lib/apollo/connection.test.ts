import { describe, expect, it } from 'vitest';
import { mergeConnection } from './connection';

const page = (cursors: string[], hasNextPage: boolean) => ({
  edges: cursors.map((cursor) => ({ cursor })),
  pageInfo: { hasNextPage, endCursor: cursors.at(-1) ?? null },
});

describe('mergeConnection', () => {
  it('replaces the list when there is no cursor (first page, refetch, new filter)', () => {
    const first = page(['a', 'b'], true);
    expect(mergeConnection(page(['x'], false), first, undefined)).toBe(first);
    expect(mergeConnection(page(['x'], false), first, null)).toBe(first);
    expect(mergeConnection(undefined, first, 'b')).toBe(first);
  });

  it('appends the next page and takes its pageInfo', () => {
    const merged = mergeConnection(
      page(['a', 'b'], true),
      page(['c', 'd'], false),
      'b',
    );
    expect(merged.edges.map((e) => e.cursor)).toEqual(['a', 'b', 'c', 'd']);
    expect(merged.pageInfo).toEqual({ hasNextPage: false, endCursor: 'd' });
  });

  it('does not repeat an edge that arrives twice (overlapping pages)', () => {
    const merged = mergeConnection(
      page(['a', 'b'], true),
      page(['b', 'c'], true),
      'a',
    );
    expect(merged.edges.map((e) => e.cursor)).toEqual(['a', 'b', 'c']);
  });
});
