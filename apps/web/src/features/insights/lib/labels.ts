export interface CategoryLike {
  name: string | null;
  systemKey: string | null;
}

/** Display name: a user-created category's literal name, else its translated system key. */
export function categoryLabel(
  category: CategoryLike | undefined,
  t: { (key: string): string; has(key: string): boolean },
): string {
  if (!category) return t('ledger.categories.uncategorized');
  if (category.name) return category.name;
  const key = `ledger.categories.${category.systemKey}`;
  return category.systemKey && t.has(key)
    ? t(key)
    : t('ledger.categories.uncategorized');
}
