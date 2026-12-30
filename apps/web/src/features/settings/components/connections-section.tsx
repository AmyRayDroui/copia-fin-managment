'use client';

import { useMutation, useQuery } from '@apollo/client/react';
import { AccountsDocument } from '@hl/accounts/client';
import {
  ConnectAppDocument,
  ConnectionsDocument,
  CreatePairingCodeDocument,
  DisconnectAppDocument,
  SetConnectionAccountDocument,
  type ConnectionsQuery,
} from '@hl/connections/client';
import type { Locale } from '@hl/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { ConfirmDialog, Field } from '../../../components/dialog';
import { formatDateTime, formatDay } from '../../../lib/format';
import { useErrorText } from '../../../lib/use-error-text';
import { useHouseholds } from '../lib/use-households';
import { Section } from './section';

type Link = ConnectionsQuery['connections']['links'][number];
const REFETCH = { refetchQueries: ['Connections'] };
/** While a code is on screen, the other app may use it at any moment. */
const POLL_MS = 3000;

function AccountSelect({
  label,
  value,
  onChange,
  accounts,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (id: string) => void;
  accounts: readonly { id: string; name: string }[];
  disabled?: boolean;
}) {
  return (
    <Field label={label}>
      <select
        className="input"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** Read out from here, typed in there. */
function CodeForm({
  account,
  baseUrl,
  known,
}: {
  account: string;
  baseUrl: string;
  known: number;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const errorText = useErrorText();
  const [create, { loading, error }] = useMutation(CreatePairingCodeDocument);
  const [issued, setIssued] = useState<{ code: string; expiresAt: string }>();
  const { stopPolling, startPolling } = useQuery(ConnectionsDocument);
  useEffect(() => {
    if (!issued) return undefined;
    startPolling(POLL_MS);
    return stopPolling;
  }, [issued, startPolling, stopPolling]);
  // Used: it is good for nothing any more.
  useEffect(() => setIssued(undefined), [known]);
  return (
    <div className="grid gap-3">
      <h3 className="font-extrabold">{t('connections.create.title')}</h3>
      <p className="text-sm text-muted">{t('connections.create.hint')}</p>
      {issued ? (
        <div className="grid gap-2 rounded-2xl bg-soft p-4">
          {(
            [
              ['address', baseUrl],
              ['code', issued.code],
            ] as const
          ).map(([key, value]) => (
            <Field key={key} label={t(`connections.create.${key}`)}>
              <input
                className="input"
                readOnly
                dir="ltr"
                value={value}
                onFocus={(e) => e.target.select()}
              />
            </Field>
          ))}
          <p role="status" className="text-sm text-muted">
            {t('connections.create.until', {
              time: formatDateTime(issued.expiresAt, locale),
            })}
          </p>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="font-bold text-exp">
          {errorText(error)}
        </p>
      ) : null}
      <div>
        <button
          type="button"
          className="btn"
          disabled={loading}
          onClick={() =>
            void create({ variables: { draftAccountId: account } }).then(
              ({ data }) => data && setIssued(data.createPairingCode),
              () => undefined, // the error shows above
            )
          }
        >
          {t('connections.create.button')}
        </button>
      </div>
    </div>
  );
}

/** Read out from there, typed in here. */
function ConnectForm({ account }: { account: string }) {
  const t = useTranslations();
  const errorText = useErrorText();
  const [connect, { loading, error }] = useMutation(
    ConnectAppDocument,
    REFETCH,
  );
  const [url, setUrl] = useState('');
  const [code, setCode] = useState('');
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void connect({
          variables: { input: { url, code, draftAccountId: account } },
        }).then(
          () => {
            setUrl('');
            setCode('');
          },
          () => undefined, // the error shows below
        );
      }}
    >
      <h3 className="font-extrabold">{t('connections.enter.title')}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('connections.enter.url')}>
          <input
            className="input"
            dir="ltr"
            type="url"
            inputMode="url"
            placeholder="https://"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </Field>
        <Field label={t('connections.enter.code')}>
          <input
            className="input"
            dir="ltr"
            autoComplete="off"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </Field>
      </div>
      {error ? (
        <p role="alert" className="font-bold text-exp">
          {errorText(error)}
        </p>
      ) : null}
      <div>
        <button
          type="submit"
          className="btn"
          disabled={loading || !url.trim() || !code.trim()}
        >
          {t('connections.enter.button')}
        </button>
      </div>
    </form>
  );
}

/** Another household app that tells about purchases and hears about bills. Owners change it. */
export function ConnectionsSection() {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const errorText = useErrorText();
  const query = useQuery(ConnectionsDocument);
  const accounts = useQuery(AccountsDocument).data?.accounts;
  const { me, currentId, households } = useHouseholds();
  const [move, moving] = useMutation(SetConnectionAccountDocument);
  const [disconnect, disconnecting] = useMutation(
    DisconnectAppDocument,
    REFETCH,
  );
  const [leaving, setLeaving] = useState<Link>();
  const [chosen, setChosen] = useState('');
  const isOwner =
    households
      .find((h) => h.id === currentId)
      ?.members.some((m) => m.userId === me?.id && m.role === 'owner') ?? false;
  const account =
    chosen ||
    (accounts?.find((a) => a.type === 'card') ?? accounts?.[0])?.id ||
    '';
  const data = query.data?.connections;
  const close = () => {
    setLeaving(undefined);
    disconnecting.reset();
  };

  let body;
  if (!data?.enabled)
    body = <p className="text-sm text-muted">{t('connections.off')}</p>;
  else
    body = (
      <>
        <p className="text-sm text-muted">{t('connections.intro')}</p>
        <p className="text-sm text-muted">{t('connections.shares')}</p>
        {data.links.length === 0 ? <p>{t('connections.none')}</p> : null}
        <ul>
          {data.links.map((l) => (
            <li key={l.id} className="rowi !items-end">
              <div className="grid min-w-[180px] flex-1 gap-0.5">
                <b>
                  <bdi>{l.host}</bdi>
                </b>
                <span className="text-sm text-muted">
                  {t('connections.since', {
                    date: formatDay(l.createdAt, locale),
                  })}
                </span>
                {l.failing ? (
                  <span className="text-sm font-bold text-exp">
                    {t('connections.failing')}
                  </span>
                ) : null}
              </div>
              <AccountSelect
                label={t('connections.account')}
                value={l.draftAccountId ?? accounts?.[0]?.id ?? ''}
                accounts={accounts ?? []}
                disabled={!isOwner || moving.loading}
                onChange={(draftAccountId) =>
                  void move({
                    variables: { id: l.id, draftAccountId },
                  }).catch(() => undefined)
                }
              />
              {isOwner ? (
                <button
                  type="button"
                  className="btn"
                  aria-label={t('connections.disconnect.named', {
                    host: l.host,
                  })}
                  onClick={() => setLeaving(l)}
                >
                  {t('connections.disconnect.button')}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
        {moving.error ? (
          <p role="alert" className="font-bold text-exp">
            {errorText(moving.error)}
          </p>
        ) : null}
      </>
    );

  return (
    <>
      <Section
        title={t('connections.title')}
        loading={!data && !query.error}
        error={query.error && !data ? errorText(query.error) : undefined}
        onRetry={() => void query.refetch()}
      >
        {body}
      </Section>
      {data?.enabled && accounts && households.length > 0 ? (
        !isOwner ? (
          <p className="text-sm text-muted">{t('connections.ownersOnly')}</p>
        ) : accounts.length === 0 ? (
          <p className="text-sm text-muted">{t('connections.needsAccount')}</p>
        ) : (
          <section
            className="card grid gap-6"
            aria-label={t('connections.enter.button')}
          >
            <div className="grid gap-2">
              <AccountSelect
                label={t('connections.account')}
                value={account}
                accounts={accounts}
                onChange={setChosen}
              />
              <p className="text-sm text-muted">
                {t('connections.accountHint')}
              </p>
            </div>
            <CodeForm
              account={account}
              baseUrl={data.baseUrl ?? ''}
              known={data.links.length}
            />
            <ConnectForm account={account} />
          </section>
        )
      ) : null}
      {leaving ? (
        <ConfirmDialog
          title={t('connections.disconnect.named', { host: leaving.host })}
          message={t('connections.disconnect.message')}
          confirmLabel={t('connections.disconnect.button')}
          busy={disconnecting.loading}
          error={disconnecting.error && errorText(disconnecting.error)}
          onCancel={close}
          onConfirm={() =>
            void disconnect({ variables: { id: leaving.id } }).then(
              close,
              () => undefined, // the error shows in the dialog
            )
          }
        />
      ) : null}
    </>
  );
}
