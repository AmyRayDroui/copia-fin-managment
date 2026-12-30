import { useMutation } from '@apollo/client/react';
import { parseAmount } from '@hl/money';
import { assetKinds, holdingKinds, MAX_HOLDING_NAME } from '@hl/networth';
import {
  CloseHoldingDocument,
  CreateHoldingDocument,
  DeleteHoldingDocument,
  RecordValuationDocument,
  UpdateHoldingDocument,
  type HoldingRowFragment,
} from '@hl/networth/client';
import { useState } from 'react';
import { Alert } from 'react-native';
import {
  Chips,
  DayStepper,
  FormSheet,
  TextField,
} from '../../../components/form';
import { Button } from '../../../components/ui';
import { isolate, today } from '../../../lib/format';
import { useNetWorthSave } from '../../../lib/use-net-worth-save';
import { useApp } from '../../../providers/app';

function useValue() {
  const { t } = useApp();
  const [text, setText] = useState('');
  const [date, setDate] = useState(today(new Date()));
  const value = parseAmount(text);
  return {
    valuation: value === undefined ? undefined : { date, value },
    fields: (
      <>
        <TextField
          label={t('networth.form.value')}
          value={text}
          keyboardType="decimal-pad"
          onChange={setText}
        />
        <DayStepper
          label={t('networth.form.date')}
          value={date}
          months
          onChange={setDate}
        />
      </>
    ),
  };
}

export function ValueSheet({
  holding,
  onClose,
}: {
  holding: HoldingRowFragment;
  onClose: () => void;
}) {
  const { t } = useApp();
  const [record] = useMutation(RecordValuationDocument);
  const { save, ...state } = useNetWorthSave(onClose);
  const { valuation, fields } = useValue();
  return (
    <FormSheet
      {...state}
      title={t('networth.form.valueTitle', { name: isolate(holding.name) })}
      onSave={
        valuation &&
        (() =>
          save(record({ variables: { holdingId: holding.id, valuation } })))
      }
      onClose={onClose}
    >
      {fields}
    </FormSheet>
  );
}

/** Adds one with its first value; or renames, closes, reopens or deletes the given one. */
export function HoldingSheet({
  holding,
  onClose,
}: {
  holding?: HoldingRowFragment;
  onClose: () => void;
}) {
  const { t } = useApp();
  const [create] = useMutation(CreateHoldingDocument);
  const [update] = useMutation(UpdateHoldingDocument);
  const [close] = useMutation(CloseHoldingDocument);
  const [remove] = useMutation(DeleteHoldingDocument);
  const { save, ...state } = useNetWorthSave(onClose);
  const [kind, setKind] = useState<string>(holding?.kind ?? assetKinds[0]);
  const [name, setName] = useState(holding?.name ?? '');
  const { valuation, fields } = useValue();
  const input = { kind, name: name.trim() };
  const submit = () => {
    if (holding) save(update({ variables: { id: holding.id, input } }));
    else if (valuation)
      save(create({ variables: { input, first: valuation } }));
  };
  const ask = (title: string, message: string, work: () => Promise<unknown>) =>
    Alert.alert(title, message, [
      { text: t('common.action.cancel'), style: 'cancel' },
      { text: title, style: 'destructive', onPress: () => save(work()) },
    ]);
  const actions = ({ id, name, closedOn }: HoldingRowFragment) => (
    <>
      <Button
        variant="outline"
        disabled={state.busy}
        label={t(
          closedOn ? 'networth.holdings.reopen' : 'networth.holdings.close',
        )}
        onPress={() =>
          closedOn
            ? save(close({ variables: { id } }))
            : ask(
                t('networth.form.closeTitle'),
                t('networth.form.closeIntro', { name: isolate(name) }),
                () => close({ variables: { id, on: today(new Date()) } }),
              )
        }
      />
      <Button
        variant="outline"
        disabled={state.busy}
        label={t('networth.delete.title')}
        onPress={() =>
          ask(
            t('networth.delete.title'),
            t('networth.delete.message', { name }),
            () => remove({ variables: { id } }),
          )
        }
      />
    </>
  );
  return (
    <FormSheet
      {...state}
      title={t(holding ? 'networth.form.editTitle' : 'networth.form.newTitle')}
      onSave={input.name && (holding || valuation) ? submit : undefined}
      onClose={onClose}
    >
      <TextField
        label={t('networth.form.name')}
        value={name}
        maxLength={MAX_HOLDING_NAME}
        onChange={setName}
      />
      <Chips
        label={t('networth.form.kind')}
        options={holdingKinds.map((k) => ({
          id: k,
          label: t(`networth.kinds.${k}`),
        }))}
        value={kind}
        onChange={setKind}
      />
      {holding ? actions(holding) : fields}
    </FormSheet>
  );
}
