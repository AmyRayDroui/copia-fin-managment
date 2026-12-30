'use client';

import { useMutation } from '@apollo/client/react';
import { exportKinds } from '@hl/exports';
import { DELETE_CONFIRMATION } from '@hl/identity';
import {
  DeleteHouseholdDocument,
  type HouseholdMembersFragment,
} from '@hl/identity/client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Field, FormDialog } from '../../../components/dialog';
import { useToast } from '../../../components/toaster';
import { useErrorText } from '../../../lib/use-error-text';
import { ExportButton } from '../../exports/components/export-button';
import { useHouseholds, useResetHousehold } from '../lib/use-households';
import { Section } from './section';

function DeleteHousehold({
  household,
}: {
  household: HouseholdMembersFragment;
}) {
  const t = useTranslations();
  const toast = useToast();
  const errorText = useErrorText();
  const reset = useResetHousehold();
  const [run, { loading, error, reset: clear }] = useMutation(
    DeleteHouseholdDocument,
  );
  const [typed, setTyped] = useState<string>();
  const word = t('identity.household.delete.word');
  const title = t('identity.household.delete.title');
  const close = () => {
    setTyped(undefined);
    clear();
  };
  const remove = () =>
    // The word is translated for people; the API always gets the same one.
    void run({ variables: { confirmation: DELETE_CONFIRMATION } }).then(
      async () => {
        close();
        toast.push('success', t('identity.household.delete.done'));
        await reset();
      },
      () => undefined, // a failure shows in the dialog
    );
  return (
    <Section title={title}>
      <p className="text-sm text-muted">
        {t('identity.household.delete.hint')}
      </p>
      <div>
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => setTyped('')}
        >
          {title}
        </button>
      </div>
      {typed === undefined ? null : (
        <FormDialog
          title={title}
          submitLabel={t('common.action.delete')}
          danger
          valid={typed.trim().toLowerCase() === word.toLowerCase()}
          busy={loading}
          error={error && errorText(error)}
          onCancel={close}
          onSubmit={remove}
        >
          <p>
            {t('identity.household.delete.message', {
              count: household.members.length,
            })}
          </p>
          <Field label={t('identity.household.delete.label', { word })}>
            <input
              className="input"
              value={typed}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              onChange={(e) => setTyped(e.target.value)}
            />
          </Field>
        </FormDialog>
      )}
    </Section>
  );
}

/** Taking the data out, and (for owners) deleting it. */
export function DataSection() {
  const t = useTranslations();
  const { me, currentId, households } = useHouseholds();
  const current = households.find((h) => h.id === currentId);
  const isOwner = current?.members.some(
    (m) => m.userId === me?.id && m.role === 'owner',
  );
  return (
    <>
      <Section title={t('exports.title')}>
        <p className="text-sm text-muted">{t('exports.intro')}</p>
        <ul>
          {exportKinds.map((kind) => {
            const name = t(`exports.files.${kind}`);
            return (
              <li key={kind} className="rowi">
                <b className="flex-1">{name}</b>
                <ExportButton
                  kind={kind}
                  label={t('exports.download')}
                  name={t('exports.downloadNamed', { name })}
                />
              </li>
            );
          })}
        </ul>
      </Section>
      {current && isOwner ? <DeleteHousehold household={current} /> : null}
    </>
  );
}
