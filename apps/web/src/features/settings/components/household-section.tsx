'use client';

import { useMutation, useQuery } from '@apollo/client/react';
import { AccountsDocument } from '@hl/accounts/client';
import {
  AcceptInviteDocument,
  HouseholdDocument,
  InviteMemberDocument,
  LeaveHouseholdDocument,
  MakeOwnerDocument,
  RemoveMemberDocument,
  UpdateDisplayNameDocument,
  type HouseholdMembersFragment,
} from '@hl/identity/client';
import type { Locale } from '@hl/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog, Field } from '../../../components/dialog';
import { formatDateTime } from '../../../lib/format';
import { useErrorText } from '../../../lib/use-error-text';
import { inviteLink, inviteToken } from '../lib/forms';
import { useHouseholds, useResetHousehold } from '../lib/use-households';
import { Section } from './section';

type Member = HouseholdMembersFragment['members'][number];
type Confirm =
  { kind: 'remove' | 'makeOwner'; member: Member } | { kind: 'leave' };

/** What the other members see instead of "Member". */
function DisplayName({ current }: { current: string | null }) {
  const t = useTranslations();
  const errorText = useErrorText();
  const [name, setName] = useState(current ?? '');
  const [save, { loading, error, data }] = useMutation(
    UpdateDisplayNameDocument,
    { refetchQueries: ['Household', 'MyHouseholds'] },
  );
  return (
    <Section title={t('identity.household.nameTitle')}>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save({ variables: { displayName: name } }).catch(() => {});
        }}
      >
        <Field
          label={t('identity.household.nameLabel')}
          hint={t('identity.household.nameHint')}
        >
          <input
            className="input"
            value={name}
            maxLength={60}
            autoComplete="name"
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        {error ? (
          <p role="alert" className="font-bold text-exp">
            {errorText(error)}
          </p>
        ) : null}
        <div className="flex items-center gap-2.5">
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {t('common.action.save')}
          </button>
          <span
            role="status"
            className="text-sm font-bold text-inc empty:hidden"
          >
            {data && !loading ? t('identity.household.nameSaved') : ''}
          </span>
        </div>
      </form>
    </Section>
  );
}

/** Members and what an owner can do with them, invites (the token is shown once, here), switching and joining. */
export function HouseholdSection({
  initialToken = '',
}: {
  initialToken?: string;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const errorText = useErrorText();
  const household = useQuery(HouseholdDocument);
  const [invite, inviteState] = useMutation(InviteMemberDocument);
  const [accept, acceptState] = useMutation(AcceptInviteDocument);
  const [remove, removeState] = useMutation(RemoveMemberDocument);
  const [promote, promoteState] = useMutation(MakeOwnerDocument);
  const [leave, leaveState] = useMutation(LeaveHouseholdDocument);
  const accounts = useQuery(AccountsDocument);
  const mine = useHouseholds();
  const reset = useResetHousehold();
  const [confirm, setConfirm] = useState<Confirm>();
  const [joining, setJoining] = useState(false);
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
        setJoining(false);
        await reset();
      },
      () => setJoining(false),
    );

  const members = household.data?.household.members ?? [];
  const isOwner = members.some(
    (m) => m.userId === mine.me?.id && m.role === 'owner',
  );
  const nameOf = (m: Member) => {
    const name = m.displayName;
    if (m.userId !== mine.me?.id) return name ?? t('identity.household.member');
    return name
      ? t('identity.household.you', { name })
      : t('identity.household.youOnly');
  };

  const closeConfirm = () => {
    setConfirm(undefined);
    for (const s of [removeState, promoteState, leaveState]) s.reset();
  };
  const run = (c: Confirm) => {
    if (c.kind === 'leave') return leave().then(reset);
    const variables = { memberId: c.member.id };
    return c.kind === 'remove' ? remove({ variables }) : promote({ variables });
  };
  const confirmText = (c: Confirm) => {
    if (c.kind === 'leave')
      return {
        title: t('identity.household.leave'),
        message: t('identity.household.leaveMessage'),
        confirmLabel: t('identity.household.leave'),
      };
    const name = nameOf(c.member);
    return c.kind === 'remove'
      ? {
          title: t('identity.household.removeNamed', { name }),
          message: t('identity.household.removeMessage', { name }),
          confirmLabel: t('identity.household.remove'),
        }
      : {
          title: t('identity.household.makeOwnerNamed', { name }),
          message: t('identity.household.makeOwnerMessage', { name }),
          confirmLabel: t('identity.household.makeOwner'),
        };
  };
  const confirmError =
    removeState.error ?? promoteState.error ?? leaveState.error;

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
          isOwner ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={inviteState.loading}
              onClick={create}
            >
              {t('identity.household.invite')}
            </button>
          ) : null
        }
      >
        <ul>
          {members.map((m) => (
            <li key={m.id} className="rowi">
              <b className="flex-1">
                <bdi>{nameOf(m)}</bdi>
              </b>
              <span className="pill">
                {t(
                  `identity.household.roles.${m.role === 'owner' ? 'owner' : 'member'}`,
                )}
              </span>
              {isOwner && m.role !== 'owner' ? (
                <>
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-label={t('identity.household.makeOwnerNamed', {
                      name: nameOf(m),
                    })}
                    onClick={() => setConfirm({ kind: 'makeOwner', member: m })}
                  >
                    {t('identity.household.makeOwner')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-label={t('identity.household.removeNamed', {
                      name: nameOf(m),
                    })}
                    onClick={() => setConfirm({ kind: 'remove', member: m })}
                  >
                    {t('identity.household.remove')}
                  </button>
                </>
              ) : null}
            </li>
          ))}
        </ul>
        {members.length > 1 ? (
          <div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setConfirm({ kind: 'leave' })}
            >
              {t('identity.household.leave')}
            </button>
          </div>
        ) : null}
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

      {mine.households.length > 1 ? (
        <Section title={t('identity.household.listTitle')}>
          <ul>
            {mine.households.map((h) => (
              <li key={h.id} className="rowi">
                <b className="flex-1">
                  <bdi>{mine.label(h)}</bdi>
                </b>
                {h.id === mine.currentId ? (
                  <span className="pill">
                    {t('identity.household.current')}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={mine.switching}
                    aria-label={t('identity.household.switchNamed', {
                      name: mine.label(h),
                    })}
                    onClick={() => mine.switchTo(h.id)}
                  >
                    {t('identity.household.switch')}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {mine.error ? (
            <p role="alert" className="font-bold text-exp">
              {errorText(mine.error)}
            </p>
          ) : null}
        </Section>
      ) : null}

      {mine.me ? (
        <DisplayName key={mine.me.id} current={mine.me.displayName} />
      ) : null}

      <Section title={t('identity.household.joinTitle')}>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            // Leaving data behind without warning would look like losing it.
            if (accounts.data?.accounts.length === 0) join();
            else setJoining(true);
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
      {joining ? (
        <ConfirmDialog
          title={t('identity.household.joinConfirmTitle')}
          message={t('identity.household.joinConfirmMessage')}
          confirmLabel={t('identity.household.join')}
          busy={acceptState.loading}
          onCancel={() => setJoining(false)}
          onConfirm={join}
        />
      ) : null}
      {confirm ? (
        <ConfirmDialog
          {...confirmText(confirm)}
          busy={
            removeState.loading || promoteState.loading || leaveState.loading
          }
          error={confirmError ? errorText(confirmError) : undefined}
          onCancel={closeConfirm}
          onConfirm={() => void run(confirm).then(closeConfirm, () => {})}
        />
      ) : null}
    </>
  );
}
