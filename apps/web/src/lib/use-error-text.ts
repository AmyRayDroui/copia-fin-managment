import { useTranslations } from 'next-intl';
import { errorCode, errorMessageKey } from './errors';

/** An error (GraphQL or upload) -> its translated message, or the generic one for an unknown code. */
export function useErrorText() {
  const t = useTranslations();
  return (error: unknown): string => {
    const key = errorMessageKey(errorCode(error), t.has);
    return key ? t(key) : t('common.state.error');
  };
}
