'use client';

import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { householdName } from '@hl/identity';
import {
  MyHouseholdsDocument,
  SwitchHouseholdDocument,
  type HouseholdMembersFragment,
} from '@hl/identity/client';
import { useTranslations } from 'next-intl';
import { useSession } from '../../../components/session';

/** Everything cached belongs to the household left behind; the API moves the live socket itself. */
export function useResetHousehold() {
  const client = useApolloClient();
  // A query that fails to refetch shows its own error.
  return () => client.resetStore().catch(() => {});
}

/** The user's households, how to name them, and switching between them. */
export function useHouseholds() {
  const t = useTranslations();
  const { signedIn } = useSession();
  const query = useQuery(MyHouseholdsDocument, { skip: !signedIn });
  const [run, state] = useMutation(SwitchHouseholdDocument);
  const reset = useResetHousehold();
  const me = query.data?.me;
  return {
    me,
    currentId: query.data?.household.id,
    households: query.data?.myHouseholds ?? [],
    label: (h: HouseholdMembersFragment) => {
      const name = householdName(h, me?.id ?? '');
      return name.key === 'of'
        ? t('identity.household.names.of', { name: name.name })
        : t(`identity.household.names.${name.key}`);
    },
    switchTo: (id: string) =>
      void run({ variables: { id } }).then(reset, () => {}),
    switching: state.loading,
    error: state.error,
  };
}
