import { errorMessageKey } from '../errors';
import type { ImportEvent } from '@hl/ingestion/client';

type T = {
  (key: string, values?: Record<string, string | number>): string;
  has(key: string): boolean;
};

/** The "import finished" toast text for a final import event, in the current language. */
export function importToast(
  n: { kind: 'success' | 'error'; event: ImportEvent },
  t: T,
): { kind: 'success' | 'error'; message: string } {
  const { event } = n;
  if (n.kind === 'success')
    return {
      kind: 'success',
      message: t('ingestion.toast.completed', {
        inserted: event.inserted ?? 0,
        duplicates: event.duplicates ?? 0,
        failed: event.failed ?? 0,
      }),
    };
  const key = errorMessageKey(event.error ?? undefined, t.has);
  return {
    kind: 'error',
    message: t('ingestion.toast.failed', {
      reason: key ? t(key) : t('common.state.error'),
    }),
  };
}
