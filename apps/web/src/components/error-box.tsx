'use client';

import { useTranslations } from 'next-intl';

/** A failed load: the message and a retry button. */
export function ErrorBox({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  const t = useTranslations();
  return (
    <div className="card" role="alert">
      <p>{message}</p>
      <button type="button" className="btn mt-3" onClick={onRetry}>
        {t('common.state.retry')}
      </button>
    </div>
  );
}
