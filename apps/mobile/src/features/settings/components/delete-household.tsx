import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { DELETE_CONFIRMATION } from '@hl/identity';
import {
  DeleteHouseholdDocument,
  MyHouseholdsDocument,
} from '@hl/identity/client';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { FormSheet, TextField } from '../../../components/form';
import { AppText, Button, Card } from '../../../components/ui';
import { useApp } from '../../../providers/app';

/** For owners: everything in the household, for everyone and for good. */
export function DeleteHousehold() {
  const { t, colors } = useApp();
  const client = useApolloClient();
  const { data } = useQuery(MyHouseholdsDocument);
  const [run, { loading, error, reset }] = useMutation(DeleteHouseholdDocument);
  const [typed, setTyped] = useState<string>();
  const [done, setDone] = useState(false);
  const current = data?.myHouseholds.find((h) => h.id === data.household.id);
  const isOwner = current?.members.some(
    (m) => m.userId === data?.me.id && m.role === 'owner',
  );
  if (done)
    return (
      <AppText accessibilityLiveRegion="polite" color={colors.inc}>
        {t('identity.household.delete.done')}
      </AppText>
    );
  if (!current || !isOwner) return null;

  const word = t('identity.household.delete.word');
  const title = t('identity.household.delete.title');
  const close = () => {
    setTyped(undefined);
    reset();
  };
  // The word is translated for people; the API always gets the same one.
  const remove = () =>
    void run({ variables: { confirmation: DELETE_CONFIRMATION } }).then(
      () => {
        close();
        setDone(true);
        return client.resetStore().catch(() => {});
      },
      () => {}, // a failure shows in the sheet
    );
  return (
    <Card style={styles.card}>
      <AppText weight="extrabold" size={18}>
        {title}
      </AppText>
      <AppText size={13} color={colors.muted}>
        {t('identity.household.delete.hint')}
      </AppText>
      <Button variant="outline" label={title} onPress={() => setTyped('')} />
      {typed === undefined ? null : (
        <FormSheet
          title={title}
          intro={t('identity.household.delete.message', {
            count: current.members.length,
          })}
          saveLabel={t('common.action.delete')}
          busy={loading}
          error={error}
          onClose={close}
          onSave={
            typed.trim().toLowerCase() === word.toLowerCase()
              ? remove
              : undefined
          }
        >
          <TextField
            label={t('identity.household.delete.label', { word })}
            value={typed}
            onChange={setTyped}
          />
        </FormSheet>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({ card: { gap: 12 } });
