'use client';

import { useTranslations } from 'next-intl';
import { omittedErrors, type ImportJob } from '@hl/ingestion/client';

/** The rows that could not be imported: row number in the file and why, in the user's language. */
export function ErrorReport({ job }: { job: ImportJob }) {
  const t = useTranslations();
  const more = omittedErrors(job);
  return (
    <div
      className="tbl-wrap mt-2 rounded-2xl bg-soft p-2"
      data-testid="error-report"
    >
      <table className="tbl">
        <caption className="sr-only">{t('ingestion.report.caption')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('ingestion.report.row')}</th>
            <th scope="col">{t('ingestion.report.reason')}</th>
          </tr>
        </thead>
        <tbody>
          {job.errors.map((e, i) => {
            const key = `ingestion.rowErrors.${e.code}`;
            return (
              <tr key={`${e.row}-${i}`}>
                <td className="num">{e.row}</td>
                <td>
                  {t.has(key) ? t(key) : t('ingestion.rowErrors.UNKNOWN')}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {more > 0 ? (
        <p className="p-2 text-sm text-muted">
          {t('ingestion.report.more', { count: more })}
        </p>
      ) : null}
    </div>
  );
}
