import { useQuery } from '@apollo/client/react';
import { progress } from '@hl/goals';
import { GoalsDocument, type GoalRowFragment } from '@hl/goals/client';
import { isDebt } from '@hl/networth';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  AppText,
  Button,
  Card,
  ErrorBox,
  Skeleton,
} from '../../../components/ui';
import { formatMoney, isolate } from '../../../lib/format';
import { useErrorText } from '../../../lib/use-error-text';
import { useApp } from '../../../providers/app';
import { goalText } from '../lib/text';
import { ContributeSheet, GoalSheet, type Option } from './goal-sheets';

type Open =
  | { kind: 'form'; goal?: GoalRowFragment }
  | { kind: 'contribute'; goal: GoalRowFragment };

/** Amounts to reach: how far along, and what it takes a month. Part of the net worth screen. */
export function Goals({
  accounts,
  holdings,
}: {
  accounts: readonly Option[];
  holdings: readonly (Option & { kind: string; closedOn?: string | null })[];
}) {
  const { t, locale, colors } = useApp();
  const errorText = useErrorText();
  const { data, error, refetch } = useQuery(GoalsDocument, {
    fetchPolicy: 'cache-and-network',
  });
  const [open, setOpen] = useState<Open>();
  const close = () => setOpen(undefined);

  const row = (g: GoalRowFragment) => {
    const follows = [...accounts, ...holdings].find(
      (x) => x.id === (g.linkedAccountId ?? g.linkedHoldingId),
    );
    return (
      <View key={g.id} style={styles.item}>
        <AppText weight="bold">{g.name}</AppText>
        {g.saved === null || g.saved === undefined ? null : (
          <AppText>
            {t('goals.of', {
              saved: formatMoney(g.saved, locale),
              target: formatMoney(g.target, locale),
            })}
          </AppText>
        )}
        <View style={[styles.track, { backgroundColor: colors.soft }]}>
          <View
            style={[
              styles.fill,
              {
                width: `${progress(g.target, g.saved ?? 0) * 100}%`,
                backgroundColor: colors.accent,
              },
            ]}
          />
        </View>
        <AppText size={13} color={colors.muted}>
          {goalText(t, locale, g)}
        </AppText>
        {follows ? (
          <AppText size={13} color={colors.muted}>
            {t('goals.follows', { name: isolate(follows.name) })}
          </AppText>
        ) : null}
        <View style={styles.row}>
          {follows ? null : (
            <Button
              label={t('goals.contribute.add')}
              accessibilityLabel={`${t('goals.contribute.add')}: ${g.name}`}
              onPress={() => setOpen({ kind: 'contribute', goal: g })}
            />
          )}
          <Button
            variant="outline"
            label={t('common.action.edit')}
            accessibilityLabel={t('common.action.editNamed', { name: g.name })}
            onPress={() => setOpen({ kind: 'form', goal: g })}
          />
        </View>
      </View>
    );
  };

  return (
    <Card style={styles.card}>
      <AppText accessibilityRole="header" weight="extrabold" size={18}>
        {t('goals.title')}
      </AppText>
      {data ? (
        data.goals.length > 0 ? (
          data.goals.map(row)
        ) : (
          <AppText color={colors.muted}>{t('goals.empty')}</AppText>
        )
      ) : error ? (
        <ErrorBox message={errorText(error)} onRetry={() => void refetch()} />
      ) : (
        <Skeleton height={120} />
      )}
      <Button
        label={t('goals.add')}
        onPress={() => setOpen({ kind: 'form' })}
      />
      {open?.kind === 'form' ? (
        <GoalSheet
          goal={open.goal}
          accounts={accounts}
          assets={holdings.filter((h) => !isDebt(h.kind) && !h.closedOn)}
          onClose={close}
        />
      ) : null}
      {open?.kind === 'contribute' ? (
        <ContributeSheet goal={open.goal} onClose={close} />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 14 },
  item: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  track: { height: 7, borderRadius: 4, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4 },
});
