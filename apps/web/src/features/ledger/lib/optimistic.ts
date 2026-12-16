import type {
  BulkCategorizeMutation,
  TransactionRowFragment,
  UpdateTransactionMutation,
} from '@hl/ledger/client';

/** What `updateTransaction` will return for a re-categorisation: shown instantly, replaced on reply. */
export function optimisticCategorize(
  tx: TransactionRowFragment,
  categoryId: string | null,
): UpdateTransactionMutation {
  return { updateTransaction: { ...tx, categoryId } };
}

export const optimisticBulk = (
  ids: readonly string[],
): BulkCategorizeMutation => ({
  bulkCategorize: ids.length,
});

/** The slice of the Apollo cache `applyCategory` writes through. */
export interface CategoryCache {
  identify(o: { __typename: string; id: string }): string | undefined;
  modify(o: { id: string; fields: Record<string, () => unknown> }): boolean;
}

/** Writes a category onto each cached transaction (a bulk edit's optimistic and final update). */
export function applyCategory(
  cache: CategoryCache,
  ids: readonly string[],
  categoryId: string | null,
) {
  for (const id of ids) {
    const ref = cache.identify({ __typename: 'Transaction', id });
    if (ref)
      cache.modify({ id: ref, fields: { categoryId: () => categoryId } });
  }
}
