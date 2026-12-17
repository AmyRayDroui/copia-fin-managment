'use client';

import { AccountsDocument } from '@hl/accounts/client';
import { UPLOAD_EXTENSIONS } from '@hl/ingestion';
import { useQuery } from '@apollo/client/react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useId, useRef, useState, type DragEvent } from 'react';
import { Field } from '../../../components/dialog';
import { useSession, useUpload } from '../../../components/session';
import { useErrorText } from '../../../lib/use-error-text';
import { precheckFile } from '../lib/upload';

/** Parser ids the API accepts as `source` (empty = detect from the file). */
export const SOURCES = ['max', 'otsar', 'generic'] as const;

/** Drag-and-drop or picker, account + source, client-side precheck, then `POST /imports`. */
export function UploadForm() {
  const t = useTranslations();
  const errorText = useErrorText();
  const upload = useUpload();
  const { signedIn } = useSession();
  const accounts = useQuery(AccountsDocument, { skip: !signedIn });
  const fileId = useId();
  const picker = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [account, setAccount] = useState('');
  const [source, setSource] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const list = accounts.data?.accounts ?? [];
  const accountId = account || list[0]?.id || '';
  // The account's own default source, until the user picks one.
  const effectiveSource =
    source ?? list.find((a) => a.id === accountId)?.importSource ?? '';

  const choose = (next: File | undefined) => {
    setSent(false);
    if (!next) return;
    const code = precheckFile(next);
    setProblem(code ? errorText({ code }) : undefined);
    setFile(code ? null : next);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    choose(e.dataTransfer.files[0]);
  };

  const submit = async () => {
    if (!file || !accountId) return;
    setBusy(true);
    setProblem(undefined);
    try {
      await upload({ file, accountId, source: effectiveSource });
      setSent(true);
      setFile(null);
      if (picker.current) picker.current.value = '';
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  if (accounts.data && list.length === 0)
    return (
      <div className="card grid justify-items-start gap-3">
        <p>{t('ingestion.upload.noAccounts')}</p>
        <Link className="btn btn-primary" href="/settings">
          {t('ingestion.upload.addAccount')}
        </Link>
      </div>
    );

  return (
    <section className="card grid gap-4" aria-labelledby={`${fileId}-h`}>
      <h2 id={`${fileId}-h`} className="text-lg font-extrabold">
        {t('ingestion.upload.title')}
      </h2>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Field label={t('ingestion.upload.account')}>
          <select
            className="input"
            value={accountId}
            onChange={(e) => {
              setAccount(e.target.value);
              setSource(null);
            }}
          >
            {list.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('ingestion.upload.source')}>
          <select
            className="input"
            value={effectiveSource}
            onChange={(e) => setSource(e.target.value)}
          >
            <option value="">{t('ingestion.sources.auto')}</option>
            {SOURCES.map((s) => (
              <option key={s} value={s}>
                {t(`ingestion.sources.${s}`)}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div
        className="drop"
        data-over={over}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <p className="font-bold">{t('ingestion.upload.drop')}</p>
        <p className="text-sm text-muted">
          {t('ingestion.upload.limits', {
            types: UPLOAD_EXTENSIONS.join(', '),
            size: 10,
          })}
        </p>
        <input
          ref={picker}
          id={fileId}
          type="file"
          data-testid="import-file"
          className="sr-only"
          accept={UPLOAD_EXTENSIONS.join(',')}
          onChange={(e) => choose(e.target.files?.[0])}
        />
        <label htmlFor={fileId} className="btn cursor-pointer">
          {t('ingestion.upload.choose')}
        </label>
        {file ? (
          <p className="font-bold" data-testid="import-selected">
            {file.name}
          </p>
        ) : null}
      </div>

      {problem ? (
        <p role="alert" className="font-bold text-exp">
          {problem}
        </p>
      ) : null}
      <p role="status" className="font-bold text-inc empty:hidden">
        {sent ? t('ingestion.upload.sent') : ''}
      </p>
      <div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!file || !accountId || busy}
          onClick={() => void submit()}
        >
          {busy
            ? t('ingestion.upload.uploading')
            : t('ingestion.upload.submit')}
        </button>
      </div>
    </section>
  );
}
