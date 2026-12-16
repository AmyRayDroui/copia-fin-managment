'use client';

import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import {
  AcceptInviteDocument,
  HouseholdDocument,
  InviteMemberDocument,
} from '@hl/identity/client';
import type { Locale } from '@hl/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Field } from '../../../components/dialog';
import { formatDateTime } from '../../../lib/format';
import { useErrorText } from '../../../lib/use-error-text';
import { inviteLink, inviteToken } from '../lib/forms';
import { Section } from './section';

/** Members, "invite someone" (the token is shown once, here), and "join with a token". */
export function HouseholdSection({
  initialToken = '',
}: {
  initialToken?: string;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const errorText = useErrorText();
  const client = useApolloClient();
  const household = useQuery(HouseholdDocument);
  const [invite, inviteState] = useMutation(InviteMemberDocument);
  const [accept, acceptState] = useMutation(AcceptInviteDocument);
  const [issued, setIssued] = useState<{ token: string; expiresAt: string }>();
  const [copied, setCopied] = useState(false);
  const [token, setToken] = useState(initialToken);
  const [joined, setJoined] = useState(false);

  const create = () =>
    void invite().then(
      ({ data }) => {
        setCopied(false);
        if (data) setIssued(data.inviteMember);
      },
      () => {},
    );

  const link = issued ? inviteLink(window.location.origin, issued.token) : '';
  const copy = () =>
    void navigator.clipboard?.writeText(link).then(
      () => setCopied(true),
      () => {},
    );

  const join = () =>
    void accept({ variables: { token: inviteToken(token) } }).then(
      async () => {
        setJoined(true);
        setToken('');
        setIssued(undefined);
        // A different household: everything cached belongs to the old one.
        await client.resetStore();
      },
      () => {},
    );

  return (
    <>
      <Section
        title={t('identity.household.title')}
        loading={!household.data && !household.error}
        error={
          household.error && !household.data
            ? errorText(household.error)
            : undefined
        }
        onRetry={() => void household.refetch()}
        action={
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={inviteState.loading}
            onClick={create}
          >
            {t('identity.household.invite')}
          </button>
        }
      >
        <ul>
          {household.data?.household.members.map((m) => (
            <li key={m.id} className="rowi">
              <b className="flex-1">{t('identity.household.member')}</b>
              <span className="pill">
                {t(
                  `identity.household.roles.${m.role === 'owner' ? 'owner' : 'member'}`,
                )}
              </span>
            </li>
          ))}
        </ul>
        {inviteState.error ? (
          <p role="alert" className="font-bold text-exp">
            {errorText(inviteState.error)}
          </p>
        ) : null}
        {issued ? (
          <div
            className="grid gap-2 rounded-2xl bg-soft p-4"
            data-testid="invite"
          >
            <p className="font-bold">{t('identity.household.inviteReady')}</p>
            <p className="text-sm text-muted">
              {t('identity.household.inviteOnce', {
                expires: formatDateTime(issued.expiresAt, locale),
              })}
            </p>
            <Field label={t('identity.household.token')}>
              <input
                className="input"
                readOnly
                dir="ltr"
                value={issued.token}
                onFocus={(e) => e.target.select()}
              />
            </Field>
            <Field label={t('identity.household.link')}>
              <input
                className="input"
                readOnly
                dir="ltr"
                value={link}
                onFocus={(e) => e.target.select()}
              />
            </Field>
            <div className="flex flex-wrap items-center gap-2.5">
              <button type="button" className="btn btn-sm" onClick={copy}>
                {t('identity.household.copy')}
              </button>
              <span
                role="status"
                className="text-sm font-bold text-inc empty:hidden"
              >
                {copied ? t('identity.household.copied') : ''}
              </span>
            </div>
          </div>
        ) : null}
      </Section>

      <Section title={t('identity.household.joinTitle')}>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            join();
          }}
        >
          <Field
            label={t('identity.household.joinToken')}
            hint={t('identity.household.joinHint')}
          >
            <input
              className="input"
              dir="ltr"
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          </Field>
          {acceptState.error ? (
            <p role="alert" className="font-bold text-exp">
              {errorText(acceptState.error)}
            </p>
          ) : null}
          <p role="status" className="font-bold text-inc empty:hidden">
            {joined ? t('identity.household.joined') : ''}
          </p>
          <div>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={token.trim() === '' || acceptState.loading}
            >
              {t('identity.household.join')}
            </button>
          </div>
        </form>
      </Section>
    </>
  );
}
