'use client';

import { useApolloClient, useMutation } from '@apollo/client/react';
import { assetKinds, debtKinds, MAX_HOLDING_NAME } from '@hl/networth';
import {
  CloseHoldingDocument,
  CreateHoldingDocument,
  RecordValuationDocument,
  UpdateHoldingDocument,
  type HoldingRowFragment,
} from '@hl/networth/client';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { Field, FormDialog } from '../../../components/dialog';
import { isolate, today } from '../../../lib/format';
import { onNetWorthChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';
import { parseAmount } from '@hl/money';

/** The dialog around each of the forms below: runs it, shows what went wrong, closes when done. */
function Form({
  title,
  run,
  busy,
  error,
  onClose,
  children,
}: {
  title: string;
  /** Undefined = the fields are not valid. */
  run: () => Promise<unknown> | undefined;
  busy: boolean;
  error: unknown;
  onClose: () => void;
  children: ReactNode;
}) {
  const t = useTranslations();
  const errorText = useErrorText();
  const client = useApolloClient();
  const [invalid, setInvalid] = useState(false);
  return (
    <FormDialog
      title={title}
      submitLabel={t('common.action.save')}
      onSubmit={() => {
        const work = run();
        setInvalid(!work);
        void work?.then(
          () => {
            onNetWorthChanged(client);
            onClose();
          },
          () => undefined, // shown in the dialog
        );
      }}
      onCancel={onClose}
      busy={busy}
      error={
        invalid
          ? t('networth.errors.INVALID_HOLDING')
          : error
            ? errorText(error)
            : undefined
      }
    >
      {children}
    </FormDialog>
  );
}

function ValueFields({
  value,
  date,
  onValue,
  onDate,
  autoFocus,
}: {
  value: string;
  date: string;
  onValue: (v: string) => void;
  onDate: (v: string) => void;
  autoFocus?: boolean;
}) {
  const t = useTranslations('networth.form');
  return (
    <div className="grid grid-cols-2 gap-3.5">
      <Field label={t('value')}>
        <input
          className="input num"
          inputMode="decimal"
          autoComplete="off"
          autoFocus={autoFocus}
          required
          value={value}
          onChange={(e) => onValue(e.target.value)}
        />
      </Field>
      <Field label={t('date')}>
        <input
          type="date"
          className="input"
          required
          value={date}
          onChange={(e) => onDate(e.target.value)}
        />
      </Field>
    </div>
  );
}

/** Adds one with its first value, or renames the given one. */
export function HoldingForm({
  holding,
  onClose,
}: {
  holding?: HoldingRowFragment;
  onClose: () => void;
}) {
  const t = useTranslations();
  const [create, creating] = useMutation(CreateHoldingDocument);
  const [update, updating] = useMutation(UpdateHoldingDocument);
  const [kind, setKind] = useState(holding?.kind ?? assetKinds[0]);
  const [name, setName] = useState(holding?.name ?? '');
  const [value, setValue] = useState('');
  const [date, setDate] = useState(today(new Date()));
  const run = () => {
    const input = { kind, name: name.trim() };
    const amount = parseAmount(value);
    if (!input.name) return undefined;
    if (holding) return update({ variables: { id: holding.id, input } });
    return amount === undefined
      ? undefined
      : create({ variables: { input, first: { date, value: amount } } });
  };
  const options = (kinds: readonly string[]) =>
    kinds.map((k) => (
      <option key={k} value={k}>
        {t(`networth.kinds.${k}`)}
      </option>
    ));
  return (
    <Form
      title={t(holding ? 'networth.form.editTitle' : 'networth.form.newTitle')}
      run={run}
      busy={creating.loading || updating.loading}
      error={creating.error ?? updating.error}
      onClose={onClose}
    >
      <Field label={t('networth.form.kind')}>
        <select
          className="input"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          <optgroup label={t('networth.page.assets')}>
            {options(assetKinds)}
          </optgroup>
          <optgroup label={t('networth.page.debts')}>
            {options(debtKinds)}
          </optgroup>
        </select>
      </Field>
      <Field label={t('networth.form.name')}>
        <input
          className="input"
          required
          autoFocus
          maxLength={MAX_HOLDING_NAME}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      {holding ? null : (
        <ValueFields
          value={value}
          date={date}
          onValue={setValue}
          onDate={setDate}
        />
      )}
    </Form>
  );
}

export function ValueForm({
  holding,
  onClose,
}: {
  holding: HoldingRowFragment;
  onClose: () => void;
}) {
  const t = useTranslations();
  const [record, recording] = useMutation(RecordValuationDocument);
  const [value, setValue] = useState('');
  const [date, setDate] = useState(today(new Date()));
  return (
    <Form
      title={t('networth.form.valueTitle', { name: isolate(holding.name) })}
      run={() => {
        const amount = parseAmount(value);
        return amount === undefined
          ? undefined
          : record({
              variables: {
                holdingId: holding.id,
                valuation: { date, value: amount },
              },
            });
      }}
      busy={recording.loading}
      error={recording.error}
      onClose={onClose}
    >
      <ValueFields
        value={value}
        date={date}
        onValue={setValue}
        onDate={setDate}
        autoFocus
      />
    </Form>
  );
}

export function CloseForm({
  holding,
  onClose,
}: {
  holding: HoldingRowFragment;
  onClose: () => void;
}) {
  const t = useTranslations();
  const [close, closing] = useMutation(CloseHoldingDocument);
  const [on, setOn] = useState(today(new Date()));
  return (
    <Form
      title={t('networth.form.closeTitle')}
      run={() => close({ variables: { id: holding.id, on } })}
      busy={closing.loading}
      error={closing.error}
      onClose={onClose}
    >
      <p>{t('networth.form.closeIntro', { name: isolate(holding.name) })}</p>
      <Field label={t('networth.form.closeDate')}>
        <input
          type="date"
          className="input"
          required
          value={on}
          onChange={(e) => setOn(e.target.value)}
        />
      </Field>
    </Form>
  );
}
