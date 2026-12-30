import type { ImportProgressSubscription } from '@hl/graphql';

export type ImportEvent = ImportProgressSubscription['importProgress'];

const STATUS: Record<string, string> = {
  started: 'processing',
  progress: 'processing',
  completed: 'completed',
  failed: 'failed',
};

export const isFinished = (event: string) =>
  event === 'completed' || event === 'failed';

/** The slice of Apollo's cache this uses (so tests can pass a fake). */
export interface JobCache {
  identify(o: { __typename: string; id: string }): string | undefined;
  modify(o: {
    id?: string;
    fields: Record<string, (value: unknown) => unknown>;
  }): boolean;
}

/**
 * Keeps the cached ImportJob in step with a progress event. True when the list has to be fetched
 * again: for a job the cache does not know, and at the end, as the error report only comes with it.
 */
export function applyImportProgress(
  cache: JobCache,
  event: ImportEvent,
): boolean {
  const status = STATUS[event.event];
  if (!status) return false;
  const id = cache.identify({ __typename: 'ImportJob', id: event.importJobId });
  const keep =
    <T>(next: T | null | undefined) =>
    (old: unknown) =>
      next ?? old;
  const known = cache.modify({
    ...(id ? { id } : {}),
    fields: {
      status: () => status,
      total: keep(event.total),
      inserted: keep(event.inserted),
      duplicates: keep(event.duplicates),
      failed: keep(event.failed),
      error: keep(event.error),
    },
  });
  return !known || isFinished(event.event);
}
