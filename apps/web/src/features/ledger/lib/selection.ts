export type Selection = ReadonlySet<string>;

export const toggle = (sel: Selection, id: string): Selection => {
  const next = new Set(sel);
  if (!next.delete(id)) next.add(id);
  return next;
};

/** Select every id, or none when all of them already are. */
export const toggleAll = (sel: Selection, ids: readonly string[]): Selection =>
  ids.length > 0 && ids.every((id) => sel.has(id)) ? new Set() : new Set(ids);

/** Forget ids that are no longer listed (a filter change, a refetch). */
export const prune = (sel: Selection, ids: readonly string[]): Selection => {
  const present = new Set(ids);
  const kept = [...sel].filter((id) => present.has(id));
  return kept.length === sel.size ? sel : new Set(kept);
};

export const checkState = (sel: Selection, ids: readonly string[]) => {
  const n = ids.filter((id) => sel.has(id)).length;
  return {
    checked: ids.length > 0 && n === ids.length,
    partial: n > 0 && n < ids.length,
  };
};
