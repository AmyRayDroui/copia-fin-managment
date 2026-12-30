import { useQuery } from '@apollo/client/react';
import { AccountsDocument, type AccountRowFragment } from '@hl/accounts/client';
import { shiftMonth } from '@hl/budgeting';
import { AccountBalancesDocument } from '@hl/ledger/client';
import { isDebt, monthEnd } from '@hl/networth';
import {
  HoldingsDocument,
  NetWorthDocument,
  type HoldingRowFragment,
} from '@hl/networth/client';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import {
  AppText,
  Button,
  Card,
  ErrorBox,
  Skeleton,
} from '../../../components/ui';
import {
  currentMonth,
  formatAmount,
  formatDay,
  formatMoney,
} from '../../../lib/format';
import { useErrorText } from '../../../lib/use-error-text';
import { useApp } from '../../../providers/app';
import { Goals } from '../../goals/components/goals';
import { CheckSheet, OpeningSheet } from './balance-sheets';
import { HoldingSheet, ValueSheet } from './holding-sheets';
import { NetWorthChart } from './net-worth-chart';

type Open =
  | { kind: 'opening' | 'check'; account: AccountRowFragment }
  | { kind: 'edit'; holding?: HoldingRowFragment }
  | { kind: 'value'; holding: HoldingRowFragment };

const MONTHS = 12;

/** What the household has and owes, how that moved, and what it saves for. */
export function NetWorth() {
  const { t, locale, colors } = useApp();
  const errorText = useErrorText();
  const month = currentMonth(new Date());
  // Somebody else in the household may have changed these: always look again.
  const fetchPolicy = 'cache-and-network' as const;
  const history = useQuery(NetWorthDocument, {
    fetchPolicy,
    variables: { fromMonth: shiftMonth(month, 1 - MONTHS), toMonth: month },
  });
  const accounts = useQuery(AccountsDocument, { fetchPolicy });
  const balances = useQuery(AccountBalancesDocument, {
    fetchPolicy,
    variables: { on: monthEnd(month) }, // the same day as the newest point of the history
  });
  const holdings = useQuery(HoldingsDocument, { fetchPolicy });
  const [open, setOpen] = useState<Open>();
  const [refreshing, setRefreshing] = useState(false);
  const close = () => setOpen(undefined);
  const all = [history, accounts, balances, holdings] as const;
  const refetch = async () => {
    setRefreshing(true);
    await Promise.allSettled(all.map((q) => q.refetch()));
    setRefreshing(false);
  };

  if (!history.data || !accounts.data || !balances.data || !holdings.data) {
    const failure = all.map((q) => q.error).find(Boolean);
    return (
      <View style={styles.content}>
        {failure ? (
          <ErrorBox
            message={errorText(failure)}
            onRetry={() => void refetch()}
          />
        ) : (
          <Skeleton height={320} />
        )}
      </View>
    );
  }

  const points = history.data.netWorth;
  const latest = points.at(-1);
  const day = (d: string) => formatDay(d, locale);
  const title = (text: string) => (
    <AppText accessibilityRole="header" weight="extrabold" size={18}>
      {text}
    </AppText>
  );

  const accountRow = (a: AccountRowFragment) => {
    const { balance, lastCheck } =
      balances.data!.accountBalances.find((b) => b.accountId === a.id) ?? {};
    const known = balance !== null && balance !== undefined;
    const matched = lastCheck?.difference === 0;
    return (
      <View key={a.id} style={styles.item}>
        <View style={styles.row}>
          <View style={styles.grow}>
            <AppText weight="bold">{a.name}</AppText>
            <AppText size={13} color={colors.muted}>
              {a.openingDate
                ? t('networth.accounts.opening', {
                    amount: formatAmount(a.openingBalance ?? 0, locale),
                    date: day(a.openingDate),
                  })
                : t('networth.accounts.none')}
            </AppText>
            {lastCheck ? (
              <AppText size={13} color={matched ? colors.inc : colors.exp}>
                {t(matched ? 'networth.accounts.ok' : 'networth.accounts.off', {
                  amount: formatAmount(lastCheck.difference, locale),
                  date: day(lastCheck.date),
                })}
              </AppText>
            ) : null}
          </View>
          {known ? (
            <AppText weight="bold">{formatAmount(balance, locale)}</AppText>
          ) : null}
        </View>
        <View style={styles.row}>
          {known ? (
            <Button
              variant="outline"
              label={t('networth.accounts.check')}
              accessibilityLabel={`${t('networth.accounts.check')}: ${a.name}`}
              onPress={() => setOpen({ kind: 'check', account: a })}
            />
          ) : null}
          <Button
            variant={known ? 'outline' : undefined}
            label={t(known ? 'common.action.edit' : 'networth.accounts.set')}
            accessibilityLabel={`${t(known ? 'networth.accounts.change' : 'networth.accounts.set')}: ${a.name}`}
            onPress={() => setOpen({ kind: 'opening', account: a })}
          />
        </View>
      </View>
    );
  };
  const holdingRow = (h: HoldingRowFragment) => {
    const [current] = h.valuations;
    const when = h.closedOn
      ? t('networth.holdings.closed', { date: day(h.closedOn) })
      : current && t('networth.holdings.asOf', { date: day(current.date) });
    return (
      <View key={h.id} style={styles.item}>
        <View style={styles.row}>
          <View style={styles.grow}>
            <AppText weight="bold">{h.name}</AppText>
            <AppText size={13} color={colors.muted}>
              {[t(`networth.kinds.${h.kind}`), when]
                .filter(Boolean)
                .join(' · ')}
            </AppText>
          </View>
          {current && !h.closedOn ? (
            <AppText weight="bold">
              {formatAmount(current.value, locale)}
            </AppText>
          ) : null}
        </View>
        <View style={styles.row}>
          {h.closedOn ? null : (
            <Button
              label={t('networth.holdings.value')}
              accessibilityLabel={`${t('networth.holdings.value')}: ${h.name}`}
              onPress={() => setOpen({ kind: 'value', holding: h })}
            />
          )}
          <Button
            variant="outline"
            label={t('common.action.edit')}
            accessibilityLabel={t('common.action.editNamed', { name: h.name })}
            onPress={() => setOpen({ kind: 'edit', holding: h })}
          />
        </View>
      </View>
    );
  };
  const holdingCard = (key: 'assets' | 'debts') => {
    const rows = holdings.data!.holdings.filter(
      (h) => isDebt(h.kind) === (key === 'debts'),
    );
    return (
      <Card style={styles.card}>
        {title(t(`networth.holdings.${key}`))}
        {rows.length > 0 ? (
          rows.map(holdingRow)
        ) : (
          <AppText color={colors.muted}>{t('networth.holdings.none')}</AppText>
        )}
      </Card>
    );
  };

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void refetch()}
          tintColor={colors.accent}
        />
      }
    >
      {latest ? (
        <>
          <Card style={styles.card}>
            {(['assets', 'debts', 'net'] as const).map((key) => (
              <View key={key} style={styles.row}>
                <View style={styles.grow}>
                  <AppText color={colors.muted}>
                    {t(`networth.page.${key}`)}
                  </AppText>
                </View>
                <AppText
                  weight="extrabold"
                  size={key === 'net' ? 24 : 18}
                  color={
                    { assets: colors.inc, debts: colors.exp, net: colors.ink }[
                      key
                    ]
                  }
                >
                  {formatMoney(latest[key], locale)}
                </AppText>
              </View>
            ))}
          </Card>
          <NetWorthChart points={points} />
        </>
      ) : (
        <AppText color={colors.muted}>{t('networth.page.empty')}</AppText>
      )}
      <Card style={styles.card}>
        {title(t('networth.accounts.title'))}
        {accounts.data.accounts.length > 0 ? (
          accounts.data.accounts.map(accountRow)
        ) : (
          <AppText color={colors.muted}>{t('accounts.empty')}</AppText>
        )}
      </Card>
      <Button
        label={t('networth.holdings.add')}
        onPress={() => setOpen({ kind: 'edit' })}
      />
      {holdingCard('assets')}
      {holdingCard('debts')}
      <Goals
        accounts={accounts.data.accounts}
        holdings={holdings.data.holdings}
      />
      <AppText size={13} color={colors.muted}>
        {t('networth.page.note')}
      </AppText>

      {open?.kind === 'opening' ? (
        <OpeningSheet account={open.account} onClose={close} />
      ) : null}
      {open?.kind === 'check' ? (
        <CheckSheet account={open.account} onClose={close} />
      ) : null}
      {open?.kind === 'edit' ? (
        <HoldingSheet holding={open.holding} onClose={close} />
      ) : null}
      {open?.kind === 'value' ? (
        <ValueSheet holding={open.holding} onClose={close} />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  card: { gap: 14 },
  item: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  grow: { flex: 1 },
});
