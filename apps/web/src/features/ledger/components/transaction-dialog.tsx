'use client';

import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import type { Locale } from '@hl/i18n';
import {
  MarkTransferDocument,
  TransferCandidatesDocument,
  UnmarkTransferDocument,
  type TransactionRowFragment,
} from '@hl/ledger/client';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Field, FormDialog } from '../../../components/dialog';
import { formatAmount, formatDay } from '../../../lib/format';
import { onTransactionsChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';
import { accountValue, pairValue, transferTarget } from '../lib/transfer';
import type { Option } from './filters';

/** One transaction up close: whether it is a transfer, and what its other side is. */
export function TransactionDialog({
  tx,
  accounts,
  onEdit,
  onDelete,
  onClose,
}: {
  tx: TransactionRowFragment;
  accounts: Option[];
  /** Offered for a row that was added by hand. */
  onEdit: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const errorText = useErrorText();
  const client = useApolloClient();
  const isTransfer = tx.kind === 'transfer';
  const candidates = useQuery(TransferCandidatesDocument, {
    variables: { id: tx.id },
    skip: isTransfer,
    fetchPolicy: 'network-only',
  });
  const [mark, marking] = useMutation(MarkTransferDocument);
  const [unmark, unmarking] = useMutation(UnmarkTransferDocument);
  const [picked, setPicked] = useState<string>();

  const matches = candidates.data?.transferCandidates ?? [];
  // The nearest match is the likely one; without any, the person says what they know.
  const value = picked ?? (matches[0] ? pairValue(matches[0].id) : '');
  const accountName = (id: string) =>
    accounts.find((a) => a.id === id)?.label ?? '';
  const error = marking.error ?? unmarking.error;

  const submit = () =>
    void (
      isTransfer
        ? unmark({ variables: { id: tx.id } })
        : mark({ variables: { id: tx.id, ...transferTarget(value) } })
    ).then(
      () => {
        onTransactionsChanged(client); // the other side of a pair changed too
        onClose();
      },
      () => undefined, // a failure shows in the dialog
    );

  return (
    <FormDialog
      title={tx.description}
      submitLabel={t(
        isTransfer ? 'ledger.transfer.unmark' : 'ledger.transfer.mark',
      )}
      onSubmit={submit}
      onCancel={onClose}
      busy={candidates.loading || marking.loading || unmarking.loading}
      error={error && errorText(error)}
    >
      <p className="num text-muted">
        {formatDay(tx.date, locale)} · {accountName(tx.accountId)} ·{' '}
        <bdi>{formatAmount(tx.amount, locale, tx.currency)}</bdi>
      </p>
      {tx.origin === 'manual' ? (
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-muted">{t('ledger.entry.manual')}</span>
          <button type="button" className="btn btn-sm" onClick={onEdit}>
            {t('common.action.edit')}
          </button>
          <button type="button" className="btn btn-sm" onClick={onDelete}>
            {t('common.action.delete')}
          </button>
        </div>
      ) : null}
      <p>{t('ledger.transfer.explain')}</p>
      {isTransfer ? (
        tx.transferPairId ? (
          <p>{t('ledger.transfer.paired')}</p>
        ) : null
      ) : (
        <Field label={t('ledger.transfer.otherSide')}>
          <select
            className="input"
            value={value}
            onChange={(e) => setPicked(e.target.value)}
          >
            {matches.length ? (
              <optgroup label={t('ledger.transfer.matches')}>
                {matches.map((m) => (
                  <option key={m.id} value={pairValue(m.id)}>
                    {formatDay(m.date, locale)} · {accountName(m.accountId)} ·{' '}
                    {m.description}
                  </option>
                ))}
              </optgroup>
            ) : null}
            <optgroup label={t('ledger.transfer.accounts')}>
              {accounts
                .filter((a) => a.id !== tx.accountId)
                .map((a) => (
                  <option key={a.id} value={accountValue(a.id)}>
                    {a.label}
                  </option>
                ))}
            </optgroup>
            <option value="">{t('ledger.transfer.unknown')}</option>
          </select>
        </Field>
      )}
    </FormDialog>
  );
}
