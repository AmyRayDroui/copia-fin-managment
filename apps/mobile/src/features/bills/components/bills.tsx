import { AccountsDocument } from '@hl/accounts/client';
import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { billsRange, groupOccurrences } from '@hl/bills';
import {
  BillCandidatesDocument,
  BillOccurrencesDocument,
  BillsDocument,
  BillSuggestionsDocument,
  DismissBillSuggestionDocument,
  MatchBillDocument,
  ReopenBillDocument,
  SkipBillDocument,
  type BillRowFragment,
  type BillSuggestionsQuery,
  type OccurrenceRowFragment,
} from '@hl/bills/client';
import { CategoriesDocument } from '@hl/ledger/client';
import { useState } from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import {
  AppText,
  Button,
  Card,
  ErrorBox,
  MIN_TARGET,
  Skeleton,
} from '../../../components/ui';
import { formatAmount, formatDay, isolate, today } from '../../../lib/format';
import { onBillsChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';
import { useApp } from '../../../providers/app';
import { categoryLabel } from '../../insights/lib/labels';
import { PickSheet } from '../../ledger/components/pick-sheet';
import { billText } from '../lib/text';
import { BillSheet } from './bill-sheet';

type Suggestion = BillSuggestionsQuery['billSuggestions'][number];
interface Form {
  bill?: BillRowFragment;
  suggestion?: Suggestion;
}

/** What is overdue, coming and paid; the bills themselves; and charges that look like bills. */
export function Bills() {
  const { t, locale, colors } = useApp();
  const errorText = useErrorText();
  const client = useApolloClient();
  const now = today(new Date());
  const text = billText(t, locale, now);
  const bills = useQuery(BillsDocument);
  const occurrences = useQuery(BillOccurrencesDocument, {
    variables: billsRange(now),
  });
  const suggestions = useQuery(BillSuggestionsDocument);
  const accounts = useQuery(AccountsDocument);
  const categories = useQuery(CategoriesDocument);
  const [match] = useMutation(MatchBillDocument);
  const [skip] = useMutation(SkipBillDocument);
  const [reopen] = useMutation(ReopenBillDocument);
  const [dismiss] = useMutation(DismissBillSuggestionDocument);
  const [form, setForm] = useState<Form>();
  const [paying, setPaying] = useState<OccurrenceRowFragment>();
  const [refreshing, setRefreshing] = useState(false);
  const candidates = useQuery(BillCandidatesDocument, {
    variables: { occurrenceId: paying?.id ?? '' },
    skip: !paying,
    fetchPolicy: 'network-only', // the ledger may have moved on
  });

  const done = (work: Promise<unknown>) =>
    void work
      .catch((e: unknown) => Alert.alert(errorText(e)))
      .then(() => onBillsChanged(client));
  const pay = (transactionId: string | null) => {
    if (!paying) return;
    setPaying(undefined);
    done(match({ variables: { occurrenceId: paying.id, transactionId } }));
  };
  const refetch = async () => {
    setRefreshing(true);
    await Promise.allSettled(
      [bills, occurrences, suggestions].map((q) => q.refetch()),
    );
    setRefreshing(false);
  };

  const failure = bills.error ?? occurrences.error;
  if (!bills.data || !occurrences.data)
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

  const { overdue, upcoming, settled } = groupOccurrences(
    occurrences.data.billOccurrences,
    now,
  );
  const offered = suggestions.data?.billSuggestions ?? [];

  const row = (o: OccurrenceRowFragment) => {
    const variables = { occurrenceId: o.id };
    const named = (key: 'pay' | 'skip' | 'undo') => {
      const action = t(`bills.action.${key}`);
      return {
        label: action,
        accessibilityLabel: t('bills.action.for', {
          action,
          name: o.bill.name,
          date: text.day(o.dueDate),
        }),
      };
    };
    return (
      <View key={o.id} style={styles.item}>
        <View style={styles.row}>
          <View style={styles.grow}>
            <AppText weight="bold">{o.bill.name}</AppText>
            <AppText size={13} color={colors.muted}>
              {text.due(o)}
              {o.status === 'due' ? '' : ` · ${t(`bills.status.${o.status}`)}`}
            </AppText>
          </View>
          <AppText weight="bold">{text.amount(o.bill)}</AppText>
        </View>
        <View style={styles.row}>
          {o.status === 'due' ? (
            <>
              <Button {...named('pay')} onPress={() => setPaying(o)} />
              <Button
                {...named('skip')}
                variant="outline"
                onPress={() => done(skip({ variables }))}
              />
            </>
          ) : (
            <Button
              {...named('undo')}
              variant="outline"
              onPress={() => done(reopen({ variables }))}
            />
          )}
        </View>
      </View>
    );
  };
  const group = (title: string, rows: OccurrenceRowFragment[]) =>
    rows.length > 0 ? (
      <Card style={styles.card}>
        <AppText accessibilityRole="header" weight="extrabold" size={18}>
          {title}
        </AppText>
        {rows.map(row)}
      </Card>
    ) : null;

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
      <Button label={t('bills.page.add')} onPress={() => setForm({})} />
      {offered.map((s) => (
        <Card key={s.id} style={styles.card}>
          <AppText accessibilityRole="header" weight="extrabold" size={18}>
            {t('bills.suggestions.title')}
          </AppText>
          <AppText>
            {t('bills.suggestions.item', {
              name: isolate(s.name),
              amount: text.amount(s),
              every: text.every(s.everyMonths),
              count: s.count,
            })}
          </AppText>
          <View style={styles.row}>
            <Button
              label={t('bills.suggestions.add')}
              onPress={() => setForm({ suggestion: s })}
            />
            <Button
              variant="outline"
              label={t('bills.suggestions.no')}
              onPress={() => done(dismiss({ variables: { id: s.id } }))}
            />
          </View>
        </Card>
      ))}
      {bills.data.bills.length === 0 ? (
        <AppText color={colors.muted}>{t('bills.page.empty')}</AppText>
      ) : null}
      {group(t('bills.page.overdue'), overdue)}
      {group(t('bills.page.upcoming'), upcoming)}
      {group(t('bills.page.settled'), settled)}
      {bills.data.bills.length > 0 ? (
        <Card style={styles.card}>
          <AppText accessibilityRole="header" weight="extrabold" size={18}>
            {t('bills.page.all')}
          </AppText>
          {bills.data.bills.map((b) => (
            <Pressable
              key={b.id}
              accessibilityRole="button"
              accessibilityLabel={t('common.action.editNamed', {
                name: b.name,
              })}
              onPress={() => setForm({ bill: b })}
              style={styles.tap}
            >
              <AppText weight="bold">{b.name}</AppText>
              <AppText size={13} color={colors.muted}>
                {text.every(b.everyMonths)} · {text.amount(b)}
              </AppText>
            </Pressable>
          ))}
        </Card>
      ) : null}

      {form ? (
        <BillSheet
          id={form.bill?.id}
          from={form.bill ?? form.suggestion}
          accounts={(accounts.data?.accounts ?? []).map((a) => ({
            id: a.id,
            label: a.name,
          }))}
          categories={(categories.data?.categories ?? [])
            .filter((c) => c.kind === 'expense')
            .map((c) => ({ id: c.id, label: categoryLabel(c, t) }))}
          onClose={() => setForm(undefined)}
        />
      ) : null}
      <PickSheet
        visible={Boolean(paying)}
        title={t('bills.pay.title')}
        subtitle={
          candidates.data?.billCandidates.length === 0
            ? t('bills.pay.none')
            : t('bills.pay.intro', { name: paying?.bill.name ?? '' })
        }
        options={(paying ? (candidates.data?.billCandidates ?? []) : []).map(
          (r) => ({
            key: r.id,
            value: r.id,
            label: `${isolate(r.description)} · ${formatDay(r.date, locale)} · ${formatAmount(-r.amount, locale)}`,
          }),
        )}
        onPick={pay}
        onClose={() => setPaying(undefined)}
      >
        <Button label={t('bills.pay.other')} onPress={() => pay(null)} />
      </PickSheet>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  card: { gap: 14 },
  item: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  grow: { flex: 1 },
  tap: { minHeight: MIN_TARGET, justifyContent: 'center' },
});
