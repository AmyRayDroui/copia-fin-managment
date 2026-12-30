'use client';

import type { ExportKind } from '@hl/exports';
import type { Locale } from '@hl/i18n';
import type { TransactionsQueryVariables } from '@hl/ledger/client';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useExport } from '../../../components/session';
import { useToast } from '../../../components/toaster';
import { today } from '../../../lib/format';
import { useErrorText } from '../../../lib/use-error-text';
import { saveFile } from '../lib/download';

/** Downloads one CSV file. */
export function ExportButton({
  kind,
  filter,
  label,
  name,
  disabled = false,
}: {
  kind: ExportKind;
  filter?: TransactionsQueryVariables['filter'];
  label: string;
  /** For screen readers, where several of these buttons look the same. */
  name?: string;
  disabled?: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const toast = useToast();
  const errorText = useErrorText();
  const exportCsv = useExport();
  const [busy, setBusy] = useState(false);
  const run = () => {
    setBusy(true);
    void exportCsv({ kind, locale, filter })
      .then((file) => saveFile(file, `copia-${kind}-${today(new Date())}.csv`))
      .catch((error: unknown) => toast.push('error', errorText(error)))
      .finally(() => setBusy(false));
  };
  return (
    <button
      type="button"
      className="btn"
      aria-label={name}
      disabled={disabled || busy}
      onClick={run}
    >
      {busy ? t('common.state.loading') : label}
    </button>
  );
}
