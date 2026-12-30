import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { AccountsDocument } from '@hl/accounts/client';
import { IMPORT_SOURCES, UPLOAD_EXTENSIONS } from '@hl/ingestion';
import {
  canRollback,
  hasErrorReport,
  ImportJobsDocument,
  isRunning,
  precheckFile,
  progressOf,
  RollbackImportDocument,
  sortJobs,
  type ImportJob,
} from '@hl/ingestion/client';
import { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { Chips } from '../../../components/form';
import {
  AppText,
  Button,
  Card,
  ErrorBox,
  Skeleton,
} from '../../../components/ui';
import { errorMessageKey } from '../../../lib/errors';
import { formatDay, today } from '../../../lib/format';
import { onTransactionsChanged } from '../../../lib/live/handlers';
import { useErrorText } from '../../../lib/use-error-text';
import {
  pickStatement,
  type PickedStatement,
} from '../../../platform/statement';
import { useApp } from '../../../providers/app';
import { useSession } from '../../../providers/session';

const AUTO = '';
/** More rows than this are easier to read on the web. */
const ERRORS_SHOWN = 50;

/** Import a statement from the phone's files, and follow what becomes of it. */
export function Import() {
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <UploadCard />
      <History />
    </ScrollView>
  );
}

function UploadCard() {
  const { t, colors } = useApp();
  const errorText = useErrorText();
  const { upload } = useSession();
  const accounts = useQuery(AccountsDocument).data?.accounts;
  const [statement, setStatement] = useState<PickedStatement | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  // The copy goes away with the choice: another file, sent, or the screen closed. Closed while it
  // is being sent, it goes when that is over.
  const held = useRef<PickedStatement | null>(null);
  const screen = useRef({ open: true, sending: false });
  const hold = (next: PickedStatement | null) => {
    held.current?.discard();
    held.current = next;
    setStatement(next);
  };
  useEffect(() => {
    const state = screen.current;
    state.open = true;
    return () => {
      state.open = false;
      if (!state.sending) held.current?.discard();
    };
  }, []);

  const accountId = account ?? accounts?.[0]?.id;
  // The account's own format, until another one is chosen.
  const effectiveSource =
    source ?? accounts?.find((a) => a.id === accountId)?.importSource ?? AUTO;

  const choose = async () => {
    setSent(false);
    setProblem(undefined);
    try {
      const next = await pickStatement();
      if (!next) return; // cancelled: the file chosen before stays
      const code = precheckFile({ name: next.name, size: next.file.size });
      if (code) next.discard();
      hold(code ? null : next);
      if (code) setProblem(errorText({ code }));
    } catch (error) {
      setProblem(errorText(error));
    }
  };
  const submit = async () => {
    if (!statement || !accountId) return;
    setBusy(true);
    screen.current.sending = true;
    setProblem(undefined);
    try {
      await upload({
        file: statement.file,
        accountId,
        source: effectiveSource,
      });
      hold(null);
      setSent(true);
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
      screen.current.sending = false;
      if (!screen.current.open) held.current?.discard();
    }
  };

  if (!accounts) return <Skeleton height={260} />;
  if (accounts.length === 0)
    return (
      <Card>
        <AppText>{t('ingestion.upload.noAccounts')}</AppText>
      </Card>
    );
  return (
    <Card style={styles.card}>
      <AppText accessibilityRole="header" weight="extrabold" size={18}>
        {t('ingestion.upload.title')}
      </AppText>
      <Chips
        label={t('ingestion.upload.account')}
        value={accountId ?? null}
        options={accounts.map((a) => ({ id: a.id, label: a.name }))}
        onChange={(id) => {
          setAccount(id);
          setSource(null);
        }}
      />
      <Chips
        label={t('ingestion.upload.source')}
        value={effectiveSource}
        options={[AUTO, ...IMPORT_SOURCES].map((id) => ({
          id,
          label: t(`ingestion.sources.${id || 'auto'}`),
        }))}
        onChange={setSource}
      />
      <Button
        variant="outline"
        label={t('ingestion.upload.choose')}
        disabled={busy}
        onPress={() => void choose()}
      />
      <AppText
        size={statement ? 16 : 13}
        weight={statement ? 'bold' : 'regular'}
        color={statement ? colors.ink : colors.muted}
      >
        {statement?.name ??
          t('ingestion.upload.limits', {
            types: UPLOAD_EXTENSIONS.join(', '),
            size: 10,
          })}
      </AppText>
      {problem ? (
        <AppText accessibilityRole="alert" weight="bold" color={colors.exp}>
          {problem}
        </AppText>
      ) : null}
      {sent ? (
        <AppText
          accessibilityLiveRegion="polite"
          weight="bold"
          color={colors.inc}
        >
          {t('ingestion.upload.sent')}
        </AppText>
      ) : null}
      <Button
        label={t(`ingestion.upload.${busy ? 'uploading' : 'submit'}`)}
        disabled={!statement || !accountId || busy}
        onPress={() => void submit()}
      />
    </Card>
  );
}

function History() {
  const { t, colors } = useApp();
  const errorText = useErrorText();
  const client = useApolloClient();
  const { data, error, refetch } = useQuery(ImportJobsDocument);
  const accounts = useQuery(AccountsDocument).data?.accounts;
  const [rollback] = useMutation(RollbackImportDocument, {
    refetchQueries: ['ImportJobs'],
  });

  if (!data)
    return error ? (
      <ErrorBox
        message={errorText(error)}
        onRetry={() => void refetch().catch(() => undefined)}
      />
    ) : (
      <Skeleton height={160} />
    );

  const confirmRollback = (job: ImportJob) =>
    Alert.alert(
      t('ingestion.rollback.title'),
      t('ingestion.rollback.message', { count: job.inserted }),
      [
        { text: t('common.action.cancel'), style: 'cancel' },
        {
          text: t('ingestion.rollback.confirm'),
          style: 'destructive',
          onPress: () =>
            void rollback({ variables: { id: job.id } }).then(
              () => onTransactionsChanged(client),
              (e: unknown) => Alert.alert(errorText(e)),
            ),
        },
      ],
    );
  return (
    <Card style={styles.card}>
      <AppText accessibilityRole="header" weight="extrabold" size={18}>
        {t('ingestion.history.title')}
      </AppText>
      {data.importJobs.length === 0 ? (
        <AppText color={colors.muted}>{t('ingestion.history.empty')}</AppText>
      ) : null}
      {sortJobs(data.importJobs).map((job) => (
        <Job
          key={job.id}
          job={job}
          accountName={
            accounts?.find((a) => a.id === job.accountId)?.name ?? ''
          }
          onRollback={() => confirmRollback(job)}
        />
      ))}
    </Card>
  );
}

function Job({
  job,
  accountName,
  onRollback,
}: {
  job: ImportJob;
  accountName: string;
  onRollback: () => void;
}) {
  const { t, locale, colors } = useApp();
  const [open, setOpen] = useState(false);
  const share = Math.round(progressOf(job) * 100);
  const reason = errorMessageKey(job.error ?? undefined, t.has);
  const shown = job.errors.slice(0, ERRORS_SHOWN);
  const hidden = job.failed - shown.length;
  return (
    <View style={styles.job}>
      <AppText weight="bold">{accountName}</AppText>
      <AppText size={13} color={colors.muted}>
        {[
          formatDay(today(new Date(job.createdAt)), locale),
          t(`ingestion.status.${job.rolledBack ? 'rolledBack' : job.status}`),
          ...(job.source ? [t(`ingestion.sources.${job.source}`)] : []),
        ].join(' · ')}
      </AppText>
      {isRunning(job) ? (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={t('ingestion.history.progress')}
          accessibilityValue={{ min: 0, max: 100, now: share }}
          style={[styles.bar, { backgroundColor: colors.soft }]}
        >
          <View
            style={[
              styles.fill,
              { width: `${share}%`, backgroundColor: colors.accent },
            ]}
          />
        </View>
      ) : null}
      {job.status === 'failed' ? (
        <AppText accessibilityRole="alert" weight="bold" color={colors.exp}>
          {t(reason ?? 'common.state.error')}
        </AppText>
      ) : null}
      {job.total > 0 || job.status === 'completed' ? (
        <AppText size={14}>
          {t('ingestion.history.counts', {
            total: job.total,
            inserted: job.inserted,
            duplicates: job.duplicates,
            failed: job.failed,
          })}
        </AppText>
      ) : null}
      {open ? (
        <View style={[styles.report, { backgroundColor: colors.soft }]}>
          {shown.map((e, i) => {
            const key = `ingestion.rowErrors.${e.code}`;
            return (
              <AppText key={`${e.row}-${i}`} size={14}>
                {`${t('ingestion.report.row')} ${e.row}: ${t(t.has(key) ? key : 'ingestion.rowErrors.UNKNOWN')}`}
              </AppText>
            );
          })}
          {hidden > 0 ? (
            <AppText size={13} color={colors.muted}>
              {t('ingestion.report.more', { count: hidden })}
            </AppText>
          ) : null}
        </View>
      ) : null}
      <View style={styles.actions}>
        {hasErrorReport(job) ? (
          <Button
            variant="outline"
            label={
              open
                ? t('ingestion.history.hideErrors')
                : t('ingestion.history.showErrors', { count: job.failed })
            }
            onPress={() => setOpen(!open)}
          />
        ) : null}
        {canRollback(job) ? (
          <Button
            variant="outline"
            label={t('ingestion.history.rollback')}
            onPress={onRollback}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  card: { gap: 14 },
  job: { gap: 6 },
  bar: { height: 8, borderRadius: 9, overflow: 'hidden' },
  fill: { height: '100%' },
  report: { borderRadius: 14, padding: 12, gap: 6 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
});
