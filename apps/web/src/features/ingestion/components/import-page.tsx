'use client';

import { useTranslations } from 'next-intl';
import { JobList } from './job-list';
import { UploadForm } from './upload-form';

/** Import: upload a statement, watch it process, review errors, roll back. */
export function ImportPage() {
  const t = useTranslations();
  return (
    <div className="grid grid-cols-1 gap-5">
      <h1 className="text-2xl font-extrabold tracking-tight">
        {t('ingestion.title')}
      </h1>
      <UploadForm />
      <JobList />
    </div>
  );
}
