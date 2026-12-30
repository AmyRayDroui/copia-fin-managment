import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { householdName } from '@hl/identity';
import {
  MyHouseholdsDocument,
  SwitchHouseholdDocument,
} from '@hl/identity/client';
import { StyleSheet } from 'react-native';
import { AppText, Button, Card } from '../../../components/ui';
import { useErrorText } from '../../../lib/use-error-text';
import { useApp } from '../../../providers/app';

/** Only for people in more than one household: whose data the whole app shows. */
export function HouseholdCard() {
  const { t, colors } = useApp();
  const errorText = useErrorText();
  const client = useApolloClient();
  const { data } = useQuery(MyHouseholdsDocument);
  const [run, { loading, error }] = useMutation(SwitchHouseholdDocument);
  if (!data || data.myHouseholds.length < 2) return null;

  // Everything cached belongs to the household left behind; the API moves the live socket itself.
  const switchTo = (id: string) =>
    void run({ variables: { id } }).then(
      () => client.resetStore().catch(() => {}),
      () => {},
    );

  return (
    <Card style={styles.card}>
      <AppText weight="extrabold" size={18}>
        {t('identity.household.listTitle')}
      </AppText>
      {data.myHouseholds.map((h) => {
        const name = householdName(h, data.me.id);
        const label =
          name.key === 'of'
            ? t('identity.household.names.of', { name: name.name })
            : t(`identity.household.names.${name.key}`);
        const current = h.id === data.household.id;
        return (
          <Button
            key={h.id}
            variant={current ? 'solid' : 'outline'}
            label={
              current ? `${label} · ${t('identity.household.current')}` : label
            }
            disabled={current || loading}
            onPress={() => switchTo(h.id)}
          />
        );
      })}
      {error ? (
        <AppText accessibilityRole="alert" size={13} color={colors.exp}>
          {errorText(error)}
        </AppText>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({ card: { gap: 12 } });
