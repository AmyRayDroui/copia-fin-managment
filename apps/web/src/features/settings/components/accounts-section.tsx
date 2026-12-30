'use client';

import { useMutation, useQuery } from '@apollo/client/react';
import {
  AccountsDocument,
  CreateAccountDocument,
  DeleteAccountDocument,
  UpdateAccountDocument,
  type AccountsQuery,
} from '@hl/accounts/client';
import { accountTypes } from '@hl/accounts';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog, Field, FormDialog } from '../../../components/dialog';
import { useErrorText } from '../../../lib/use-error-text';
import { SOURCES } from '../../ingestion/components/upload-form';
import { isCurrency } from '../lib/forms';
import { Section } from './section';

type Account = AccountsQuery['accounts'][number];
type Dialog =
  { kind: 'form'; account?: Account } | { kind: 'delete'; account: Account };

const REFETCH = { refetchQueries: ['Accounts'], awaitRefetchQueries: true };

function AccountForm({
  account,
  householdCurrency,
  onClose,
}: {
  account?: Account;
  householdCurrency: string;
  onClose: () => void;
}) {
  const t = useTranslations();
  const errorText = useErrorText();
  const [create, createState] = useMutation(CreateAccountDocument, REFETCH);
  const [update, updateState] = useMutation(UpdateAccountDocument, REFETCH);
  const [name, setName] = useState(account?.name ?? '');
  const [type, setType] = useState(account?.type ?? accountTypes[0]);
  const [currency, setCurrency] = useState(
    account?.currency ?? householdCurrency,
  );
  const [source, setSource] = useState(account?.importSource ?? '');
  const [invalid, setInvalid] = useState<string>();
  const state = account ? updateState : createState;

  const submit = () => {
    if (name.trim() === '' || !isCurrency(currency)) {
      setInvalid(t('accounts.errors.INVALID_ACCOUNT'));
      return;
    }
    setInvalid(undefined);
    const input = {
      name: name.trim(),
      type,
      currency: currency.trim().toUpperCase(),
      importSource: source || null,
    };
    const run = account
      ? update({ variables: { id: account.id, input } })
      : create({ variables: { input } });
    void run.then(onClose, () => {});
  };

  return (
    <FormDialog
      title={
        account ? t('accounts.form.editTitle') : t('accounts.form.newTitle')
      }
      submitLabel={t('common.action.save')}
      onSubmit={submit}
      onCancel={onClose}
      busy={state.loading}
      error={invalid ?? (state.error ? errorText(state.error) : undefined)}
    >
      <Field label={t('accounts.form.name')}>
        <input
          className="input"
          value={name}
          maxLength={80}
          aria-required="true"
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field label={t('accounts.form.type')}>
        <select
          className="input"
          value={type}
          onChange={(e) => setType(e.target.value)}
        >
          {accountTypes.map((a) => (
            <option key={a} value={a}>
              {t(`accounts.types.${a}`)}
            </option>
          ))}
        </select>
      </Field>
      <Field
        label={t('accounts.form.currency')}
        hint={t('accounts.form.currencyHint')}
      >
        <input
          className="input"
          value={currency}
          maxLength={3}
          onChange={(e) => setCurrency(e.target.value)}
        />
      </Field>
      <Field
        label={t('accounts.form.source')}
        hint={t('accounts.form.sourceHint')}
      >
        <select
          className="input"
          value={source}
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
    </FormDialog>
  );
}

export function AccountsSection() {
  const t = useTranslations();
  const errorText = useErrorText();
  const accounts = useQuery(AccountsDocument);
  const [remove, removeState] = useMutation(DeleteAccountDocument, REFETCH);
  const [dialog, setDialog] = useState<Dialog>();
  const close = () => {
    setDialog(undefined);
    removeState.reset();
  };
  const list = accounts.data?.accounts ?? [];
  return (
    <Section
      title={t('accounts.title')}
      loading={!accounts.data && !accounts.error}
      error={
        accounts.error && !accounts.data ? errorText(accounts.error) : undefined
      }
      onRetry={() => void accounts.refetch()}
      action={
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => setDialog({ kind: 'form' })}
        >
          {t('accounts.add')}
        </button>
      }
    >
      {list.length === 0 ? (
        <p className="text-muted">{t('accounts.empty')}</p>
      ) : null}
      <ul>
        {list.map((a) => (
          <li key={a.id} className="rowi">
            <div className="grid flex-1 gap-0.5">
              <b>{a.name}</b>
              <span className="text-sm text-muted">
                {t(`accounts.types.${a.type}`)} · {a.currency}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              aria-label={t('common.action.editNamed', { name: a.name })}
              onClick={() => setDialog({ kind: 'form', account: a })}
            >
              {t('common.action.edit')}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              aria-label={t('common.action.deleteNamed', { name: a.name })}
              onClick={() => setDialog({ kind: 'delete', account: a })}
            >
              {t('common.action.delete')}
            </button>
          </li>
        ))}
      </ul>
      {dialog?.kind === 'form' ? (
        <AccountForm
          account={dialog.account}
          householdCurrency={list[0]?.currency ?? 'ILS'}
          onClose={close}
        />
      ) : null}
      {dialog?.kind === 'delete' ? (
        <ConfirmDialog
          title={t('accounts.delete.title')}
          message={t('accounts.delete.message', { name: dialog.account.name })}
          confirmLabel={t('common.action.delete')}
          busy={removeState.loading}
          error={removeState.error ? errorText(removeState.error) : undefined}
          onCancel={close}
          onConfirm={() =>
            void remove({ variables: { id: dialog.account.id } }).then(
              close,
              () => {},
            )
          }
        />
      ) : null}
    </Section>
  );
}
