import { NetworkStatus } from '@apollo/client';
import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { AccountsDocument } from '@hl/accounts/client';
import { manualAccount } from '@hl/ledger';
import {
  CategoriesDocument,
  DeleteTransactionDocument,
  MarkTransferDocument,
  TransactionsDocument,
  TransferCandidatesDocument,
  UnmarkTransferDocument,
  UpdateTransactionDocument,
  type TransactionRowFragment,
} from '@hl/ledger/client';
import { useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import {
  AppText,
  Button,
  ErrorBox,
  MIN_TARGET,
  Skeleton,
} from '../../../components/ui';
import {
  formatAmount,
  formatDay,
  monthLabel,
  monthYear,
  recentMonths,
} from '../../../lib/format';
import { onTransactionsChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';
import { useApp } from '../../../providers/app';
import { categoryLabel } from '../../insights/lib/labels';
import {
  EMPTY_FILTERS,
  toVariables,
  visibleRows,
  type LedgerFilters,
} from '../lib/filters';
import { optimisticCategorize } from '../lib/optimistic';
import { transferOptions, type TransferTarget } from '../lib/transfer';
import { EntrySheet } from './entry-sheet';
import { PickSheet } from './pick-sheet';
import { DraftCard } from './draft-card';
import { SuggestionCard } from './suggestion-card';

const MONTHS = 12;

/** Transactions: month + uncategorized filters, cursor-paginated list, tap a row to categorize it. */
export function Transactions() {
  const { t, locale, colors } = useApp();
  const errorText = useErrorText();
  const router = useRouter();
  const [filters, setFilters] = useState<LedgerFilters>(EMPTY_FILTERS);
  const [editing, setEditing] = useState<TransactionRowFragment | null>(null);
  /** The row on the "what is the other side" sheet. */
  const [moving, setMoving] = useState<TransactionRowFragment | null>(null);
  /** The add / edit form: `new`, or the row being edited. */
  const [entry, setEntry] = useState<'new' | TransactionRowFragment | null>(
    null,
  );
  const [notice, setNotice] = useState<string | null>(null);
  const months = useMemo(() => recentMonths(new Date(), MONTHS).reverse(), []);

  const variables = useMemo(() => toVariables(filters), [filters]);
  const list = useQuery(TransactionsDocument, {
    variables,
    notifyOnNetworkStatusChange: true,
  });
  const categories = useQuery(CategoriesDocument);
  const accounts = useQuery(AccountsDocument);
  const candidates = useQuery(TransferCandidatesDocument, {
    variables: { id: moving?.id ?? '' },
    skip: !moving,
    fetchPolicy: 'network-only',
  });
  const [update] = useMutation(UpdateTransactionDocument);
  const [mark] = useMutation(MarkTransferDocument);
  const [remove] = useMutation(DeleteTransactionDocument);
  const client = useApolloClient();
  const [unmark] = useMutation(UnmarkTransferDocument);

  // Keep the previous rows while a new filter loads.
  const data = list.data ?? list.previousData;
  const pageInfo = data?.transactions.pageInfo;
  const fetchingMore = list.networkStatus === NetworkStatus.fetchMore;
  const rows = useMemo(
    () =>
      visibleRows(data?.transactions.edges.map((e) => e.node) ?? [], filters),
    [data, filters],
  );
  const options = useMemo(
    () =>
      (categories.data?.categories ?? []).map((c) => ({
        id: c.id,
        label: categoryLabel(c, t),
      })),
    [categories.data, t],
  );
  const labelFor = (id: string | null | undefined) =>
    id
      ? (options.find((o) => o.id === id)?.label ??
        t('ledger.categories.uncategorized'))
      : t('ledger.categories.uncategorized');

  const loadMore = useCallback(() => {
    if (pageInfo?.hasNextPage && !fetchingMore)
      void list.fetchMore({ variables: { after: pageInfo.endCursor } });
  }, [list, pageInfo, fetchingMore]);

  const close = () => {
    setEditing(null);
    setMoving(null);
    setNotice(null);
  };
  const failed = (error: unknown) => setNotice(errorText(error));

  const categorize = (
    tx: TransactionRowFragment,
    categoryId: string | null,
  ) => {
    close();
    update({
      variables: { id: tx.id, input: { categoryId } },
      optimisticResponse: optimisticCategorize(tx, categoryId),
    }).catch(failed);
  };
  const markTransfer = (tx: TransactionRowFragment, target: TransferTarget) => {
    close();
    mark({ variables: { id: tx.id, ...target } }).catch(failed);
  };
  const unmarkTransfer = (tx: TransactionRowFragment) => {
    close();
    unmark({ variables: { id: tx.id } }).catch(failed);
  };

  const confirmDelete = (tx: TransactionRowFragment) =>
    Alert.alert(
      t('ledger.entry.deleteTitle'),
      t('ledger.entry.deleteMessage', { description: tx.description }),
      [
        { text: t('common.action.cancel'), style: 'cancel' },
        {
          text: t('common.action.delete'),
          style: 'destructive',
          onPress: () => {
            close();
            remove({ variables: { id: tx.id } })
              .then(() => onTransactionsChanged(client))
              .catch(failed);
          },
        },
      ],
    );

  const accountName = (id: string) =>
    accounts.data?.accounts.find((a) => a.id === id)?.name ?? '';

  /** What a row's second line says: its category, or where the transfer went. */
  const purpose = (tx: TransactionRowFragment) => {
    if (tx.kind !== 'transfer') return labelFor(tx.categoryId);
    const account = accountName(tx.counterpartAccountId ?? '');
    const marker = t('ledger.transfer.marker');
    if (!account) return marker;
    const where = tx.amount < 0 ? 'to' : 'from';
    return `${marker} · ${t(`ledger.transfer.${where}`, { account })}`;
  };

  const filterBar = (
    <View style={styles.filters}>
      {accounts.data?.accounts.length ? (
        <View style={styles.add}>
          <Button
            label={t('ledger.entry.add')}
            onPress={() => setEntry('new')}
          />
          <Button
            variant="outline"
            label={t('ingestion.upload.title')}
            onPress={() => router.push('/import')}
          />
        </View>
      ) : null}
      <DraftCard
        accountName={accountName}
        onDelete={confirmDelete}
        onError={failed}
      />
      <SuggestionCard accountName={accountName} onError={failed} />
      <FlatList
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityLabel={t('mobile.transactions.monthFilter')}
        data={[null, ...months]}
        keyExtractor={(m) => m ?? 'all'}
        contentContainerStyle={styles.chips}
        renderItem={({ item }) => {
          const selected = item === filters.month;
          const label =
            item === null
              ? t('mobile.transactions.allMonths')
              : `${monthLabel(item, locale)} ${monthYear(item, locale)}`;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              onPress={() => setFilters({ ...filters, month: item })}
              style={[
                styles.chip,
                {
                  backgroundColor: selected ? colors.accent : colors.card,
                  borderColor: selected ? colors.accent : colors.line,
                },
              ]}
            >
              <AppText
                weight="bold"
                size={14}
                color={selected ? colors.onAccent : colors.ink}
              >
                {label}
              </AppText>
            </Pressable>
          );
        }}
      />
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel={t('mobile.transactions.uncategorizedOnly')}
        accessibilityState={{ checked: filters.uncategorizedOnly }}
        onPress={() =>
          setFilters({
            ...filters,
            uncategorizedOnly: !filters.uncategorizedOnly,
          })
        }
        style={styles.toggle}
      >
        <View
          style={[
            styles.box,
            {
              borderColor: colors.accent,
              backgroundColor: filters.uncategorizedOnly
                ? colors.accent
                : 'transparent',
            },
          ]}
        >
          {filters.uncategorizedOnly ? (
            <AppText weight="extrabold" size={14} color={colors.onAccent}>
              ✓
            </AppText>
          ) : null}
        </View>
        <AppText>{t('mobile.transactions.uncategorizedOnly')}</AppText>
      </Pressable>
      {notice ? (
        <AppText accessibilityRole="alert" color={colors.exp} weight="bold">
          {notice}
        </AppText>
      ) : null}
    </View>
  );

  if (list.error && !data)
    return (
      <View style={styles.pad}>
        <ErrorBox
          message={errorText(list.error)}
          onRetry={() => void list.refetch()}
        />
      </View>
    );
  if (!data)
    return (
      <View style={[styles.pad, styles.gap]} accessibilityElementsHidden>
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} height={56} />
        ))}
      </View>
    );

  return (
    <>
      <FlatList
        data={rows}
        keyExtractor={(r) => r.id}
        ListHeaderComponent={filterBar}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={list.networkStatus === NetworkStatus.refetch}
            onRefresh={() => void list.refetch()}
            tintColor={colors.accent}
          />
        }
        onEndReached={loadMore}
        onEndReachedThreshold={0.6}
        ListEmptyComponent={
          <View style={[styles.empty]}>
            <AppText accessibilityRole="text" color={colors.muted}>
              {t(
                filters.month || filters.uncategorizedOnly
                  ? 'ledger.transactions.noMatch'
                  : 'ledger.transactions.empty',
              )}
            </AppText>
            {filters.month || filters.uncategorizedOnly ? (
              <Button
                variant="outline"
                label={t('ledger.filters.clear')}
                onPress={() => setFilters(EMPTY_FILTERS)}
              />
            ) : null}
          </View>
        }
        ListFooterComponent={
          fetchingMore ? (
            <ActivityIndicator
              style={styles.footer}
              color={colors.accent}
              accessibilityLabel={t('common.state.loading')}
            />
          ) : list.error ? (
            <View style={styles.footer}>
              <ErrorBox
                message={errorText(list.error)}
                onRetry={() => void list.refetch()}
              />
            </View>
          ) : undefined
        }
        renderItem={({ item }) => {
          const amount = formatAmount(item.amount, locale);
          const category = purpose(item);
          const day = formatDay(item.date, locale);
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.description}, ${amount}, ${day}, ${category}`}
              accessibilityHint={t('mobile.transactions.categorize', {
                description: item.description,
              })}
              onPress={() => setEditing(item)}
              style={[styles.row, { borderColor: colors.line }]}
            >
              <View style={styles.grow}>
                <AppText weight="bold" numberOfLines={1}>
                  {item.description}
                </AppText>
                <AppText size={13} color={colors.muted} numberOfLines={1}>
                  {day} · {category}
                </AppText>
              </View>
              <AppText
                weight="extrabold"
                color={
                  item.kind === 'transfer'
                    ? colors.muted
                    : item.amount < 0
                      ? colors.exp
                      : colors.inc
                }
              >
                {amount}
              </AppText>
            </Pressable>
          );
        }}
      />
      <PickSheet
        visible={editing !== null}
        title={t('mobile.transactions.pickCategory')}
        subtitle={editing?.description ?? ''}
        options={[
          { id: null, label: t('ledger.categories.uncategorized') },
          ...options,
        ].map((o) => ({
          key: o.id ?? 'none',
          label: o.label,
          value: o.id,
          selected: o.id === (editing?.categoryId ?? null),
        }))}
        onPick={(id) => editing && categorize(editing, id)}
        onClose={close}
      >
        {editing?.origin === 'manual' ? (
          <View style={styles.actions}>
            <Button
              variant="outline"
              label={t('common.action.edit')}
              onPress={() => {
                setEntry(editing);
                setEditing(null);
              }}
            />
            <Button
              variant="outline"
              label={t('common.action.delete')}
              onPress={() => confirmDelete(editing)}
            />
          </View>
        ) : null}
        {editing?.kind === 'transfer' ? (
          <Button
            label={t('ledger.transfer.unmark')}
            onPress={() => unmarkTransfer(editing)}
          />
        ) : (
          <Button
            label={t('ledger.transfer.mark')}
            onPress={() => {
              setMoving(editing);
              setEditing(null);
            }}
          />
        )}
      </PickSheet>
      <PickSheet
        visible={moving !== null}
        title={t('ledger.transfer.otherSide')}
        subtitle={t('ledger.transfer.explain')}
        options={
          moving
            ? transferOptions(
                moving,
                candidates.data?.transferCandidates ?? [],
                accounts.data?.accounts ?? [],
                {
                  day: (d) => formatDay(d, locale),
                  unknown: t('ledger.transfer.unknown'),
                },
              )
            : []
        }
        onPick={(target) => moving && markTransfer(moving, target)}
        onClose={close}
      />
      {entry ? (
        <EntrySheet
          {...(entry !== 'new' && { tx: entry })}
          accounts={(accounts.data?.accounts ?? []).map((a) => ({
            id: a.id,
            label: a.name,
          }))}
          defaultAccount={
            manualAccount(accounts.data?.accounts ?? [])?.id ?? ''
          }
          categories={options}
          onClose={() => setEntry(null)}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  add: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  pad: { padding: 16 },
  gap: { gap: 10 },
  content: { padding: 16, paddingTop: 8 },
  filters: { gap: 8, marginBottom: 8 },
  chips: { gap: 8 },
  chip: {
    minHeight: MIN_TARGET,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: MIN_TARGET,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  grow: { flex: 1 },
  actions: { flexDirection: 'row', gap: 10 },
  empty: { gap: 12, alignItems: 'flex-start', paddingVertical: 24 },
  footer: { paddingVertical: 16 },
});
