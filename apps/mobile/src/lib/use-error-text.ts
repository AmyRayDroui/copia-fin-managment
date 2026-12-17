import { useCallback } from 'react';
import { useT } from '../providers/app';
import { errorCode, errorMessageKey } from './errors';

/** An API / network error as text in the current language (the API's `extensions.code` -> a catalog message). */
export function useErrorText() {
  const t = useT();
  return useCallback(
    (error: unknown) => {
      const key = errorMessageKey(errorCode(error), t.has);
      return key ? t(key) : t('common.state.error');
    },
    [t],
  );
}
