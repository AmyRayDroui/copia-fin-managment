'use client';

import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { AccountsDocument } from '@hl/accounts/client';
import {
  ImportJobsDocument,
  RollbackImportDocument,
} from '@hl/ingestion/client';
import type { Locale } from '@hl/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { ConfirmDialog } from '../../../components/dialog';
import { ErrorBox } from '../../../components/error-box';
import { useSession } from '../../../components/session';
import { formatDateTime } from '../../../lib/format';
import { errorMessageKey } from '../../../lib/errors';
import { onTransactionsChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';
import {
  canRollback,
  hasErrorReport,
  isRunning,
  progressOf,
  sortJobs,
  type ImportJob,
} from '../lib/jobs';
import { ErrorReport } from './error-report';

function StatusPill({ job }: { job: ImportJob }) {
  const t = useTranslations();
  if (job.rolledBack)
    return <span className="pill">{t('ingestion.status.rolledBack')}</span>;
  const tone =
    job.status === 'completed'
      ? 'pill-ok'
      : job.status === 'failed'
        ? 'pill-bad'
        : '';
  return (
    <span className={`pill ${tone}`}>
      {t(`ingestion.status.${job.status}`)}
    </span>
  );
}

function JobRow({
  job,
  accountName,
  onRollback,
}: {
  job: ImportJob;
  accountName: string;
  onRollback: () => void;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const [open, setOpen] = useState(false);
  const running = isRunning(job);
  const share = Math.round(progressOf(job) * 100);
  const reason = errorMessageKey(job.error ?? undefined, t.has);
  return (
    <li
      className="rowi !items-start"
      data-testid="import-job"
      data-status={job.status}
    >
      <div className="grid min-w-[200px] flex-1 gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <b>{accountName}</b>
          {job.source ? (
            <span className="text-sm text-muted">
              {t(`ingestion.sources.${job.source}`)}
            </span>
          ) : null}
          <StatusPill job={job} />
        </div>
        <span className="text-sm text-muted">
          {formatDateTime(job.createdAt, locale)}
        </span>
        {running ? (
          <div
            className="bar"
            role="progressbar"
            aria-label={t('ingestion.history.progress')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={share}
          >
            <div style={{ inlineSize: `${share}%` }} />
          </div>
        ) : null}
        {job.status === 'failed' ? (
          <p role="alert" className="font-bold text-exp">
            {reason ? t(reason) : t('common.state.error')}
          </p>
        ) : null}
        {job.total > 0 || job.status === 'completed' ? (
          <span className="text-sm">
            {t('ingestion.history.counts', {
              total: job.total,
              inserted: job.inserted,
              duplicates: job.duplicates,
              failed: job.failed,
            })}
          </span>
        ) : null}
        {open ? <ErrorReport job={job} /> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {hasErrorReport(job) ? (
          <button
            type="button"
            className="btn btn-sm"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open
              ? t('ingestion.history.hideErrors')
              : t('ingestion.history.showErrors', { count: job.failed })}
          </button>
        ) : null}
        {canRollback(job) ? (
          <button type="button" className="btn btn-sm" onClick={onRollback}>
            {t('ingestion.history.rollback')}
          </button>
        ) : null}
      </div>
    </li>
  );
}

/** Import history (`importJobs`), kept live by the importProgress subscription (see LiveUpdates). */
export function JobList() {
  const t = useTranslations();
  const errorText = useErrorText();
  const client = useApolloClient();
  const { signedIn } = useSession();
  const jobs = useQuery(ImportJobsDocument, { skip: !signedIn });
  const accounts = useQuery(AccountsDocument, { skip: !signedIn });
  const [rollback, { loading, error, reset }] = useMutation(
    RollbackImportDocument,
  );
  const [target, setTarget] = useState<ImportJob>();

  const sorted = useMemo(
    () => sortJobs(jobs.data?.importJobs ?? []),
    [jobs.data],
  );
  const accountName = (id: string) =>
    accounts.data?.accounts.find((a) => a.id === id)?.name ?? '';

  let body;
  if (jobs.error && !jobs.data)
    body = (
      <ErrorBox
        message={errorText(jobs.error)}
        onRetry={() => void jobs.refetch()}
      />
    );
  else if (!jobs.data)
    body = <div className="skeleton h-24" aria-busy="true" />;
  else if (sorted.length === 0)
    body = <p className="text-muted">{t('ingestion.history.empty')}</p>;
  else
    body = (
      <ul>
        {sorted.map((job) => (
          <JobRow
            key={job.id}
            job={job}
            accountName={accountName(job.accountId)}
            onRollback={() => setTarget(job)}
          />
        ))}
      </ul>
    );

  const close = () => {
    setTarget(undefined);
    reset();
  };

  return (
    <section className="card grid gap-3" aria-labelledby="import-history">
      <h2 id="import-history" className="text-lg font-extrabold">
        {t('ingestion.history.title')}
      </h2>
      {body}
      {target ? (
        <ConfirmDialog
          title={t('ingestion.rollback.title')}
          message={t('ingestion.rollback.message', { count: target.inserted })}
          confirmLabel={t('ingestion.rollback.confirm')}
          busy={loading}
          error={error ? errorText(error) : undefined}
          onCancel={close}
          onConfirm={() =>
            void rollback({
              variables: { id: target.id },
              refetchQueries: ['ImportJobs'],
            })
              // Rows left: the ledger, month summary and budgets elsewhere are stale.
              .then(() => onTransactionsChanged(client))
              .then(close, () => {})
          }
        />
      ) : null}
    </section>
  );
}
