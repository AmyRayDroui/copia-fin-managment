'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ErrorBox } from '../../../components/error-box';

/** A settings section: heading, an optional action, and the list / loading / error states. */
export function Section({
  title,
  action,
  loading,
  error,
  onRetry,
  children,
}: {
  title: string;
  action?: ReactNode;
  loading?: boolean;
  error?: string | undefined;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  const t = useTranslations();
  return (
    <section className="card grid gap-3" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-extrabold">{title}</h2>
        {action}
      </div>
      {error ? (
        <ErrorBox message={error} onRetry={onRetry ?? (() => {})} />
      ) : loading ? (
        <div
          className="skeleton h-24"
          aria-busy="true"
          aria-label={t('common.state.loading')}
        />
      ) : (
        children
      )}
    </section>
  );
}
