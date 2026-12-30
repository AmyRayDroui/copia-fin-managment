'use client';

import { useMutation, useQuery } from '@apollo/client/react';
import {
  CreateRuleDocument,
  DeleteRuleDocument,
  RulesDocument,
  UpdateRuleDocument,
} from '@hl/categorization/client';
import { MAX_PATTERN_LENGTH, ruleMatches } from '@hl/categorization';
import { AccountsDocument } from '@hl/accounts/client';
import { CategoriesDocument } from '@hl/ledger/client';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { ConfirmDialog, Field, FormDialog } from '../../../components/dialog';
import { useErrorText } from '../../../lib/use-error-text';
import { categoryLabel } from '../../insights/lib/labels';
import { parsePriority } from '../lib/forms';
import {
  movePriority,
  nextPriority,
  parseTarget,
  ruleTarget,
  sortRules,
  type Rule,
} from '../lib/rules';
import { Section } from './section';

type Dialog = { kind: 'form'; rule?: Rule } | { kind: 'delete'; rule: Rule };
const REFETCH = { refetchQueries: ['Rules'], awaitRefetchQueries: true };

function RuleForm({
  rule,
  rules,
  categories,
  accounts,
  onClose,
}: {
  rule?: Rule;
  rules: readonly Rule[];
  categories: { id: string; label: string }[];
  accounts: { id: string; name: string }[];
  onClose: () => void;
}) {
  const t = useTranslations();
  const errorText = useErrorText();
  const [create, createState] = useMutation(CreateRuleDocument, REFETCH);
  const [update, updateState] = useMutation(UpdateRuleDocument, REFETCH);
  const [match, setMatch] = useState(rule?.match ?? ruleMatches[0]);
  const [pattern, setPattern] = useState(rule?.pattern ?? '');
  const [target, setTarget] = useState(
    ruleTarget(rule) || `category:${categories[0]?.id ?? ''}`,
  );
  const [priority, setPriority] = useState(
    String(rule?.priority ?? nextPriority(rules)),
  );
  const [invalid, setInvalid] = useState<string>();
  const state = rule ? updateState : createState;

  const submit = () => {
    const p = parsePriority(priority);
    const action = parseTarget(target);
    if (pattern.trim() === '' || !action || p === undefined) {
      setInvalid(t('categorization.errors.INVALID_RULE'));
      return;
    }
    setInvalid(undefined);
    const input = { match, pattern: pattern.trim(), ...action, priority: p };
    const run = rule
      ? update({ variables: { id: rule.id, input } })
      : create({ variables: { input } });
    void run.then(onClose, () => {});
  };

  return (
    <FormDialog
      title={
        rule
          ? t('categorization.rules.editTitle')
          : t('categorization.rules.newTitle')
      }
      submitLabel={t('common.action.save')}
      onSubmit={submit}
      onCancel={onClose}
      busy={state.loading}
      error={invalid ?? (state.error ? errorText(state.error) : undefined)}
    >
      <Field label={t('categorization.rules.match')}>
        <select
          className="input"
          value={match}
          onChange={(e) => setMatch(e.target.value)}
        >
          {ruleMatches.map((m) => (
            <option key={m} value={m}>
              {t(`categorization.rules.${m}`)}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t('categorization.rules.pattern')}>
        <input
          className="input"
          value={pattern}
          maxLength={MAX_PATTERN_LENGTH}
          aria-required="true"
          onChange={(e) => setPattern(e.target.value)}
        />
      </Field>
      <Field label={t('categorization.rules.target')}>
        <select
          className="input"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        >
          <optgroup label={t('categorization.rules.toCategory')}>
            {categories.map((c) => (
              <option key={c.id} value={`category:${c.id}`}>
                {c.label}
              </option>
            ))}
          </optgroup>
          <optgroup label={t('categorization.rules.toAccount')}>
            {accounts.map((a) => (
              <option key={a.id} value={`account:${a.id}`}>
                {a.name}
              </option>
            ))}
          </optgroup>
        </select>
      </Field>
      <Field
        label={t('categorization.rules.priority')}
        hint={t('categorization.rules.priorityHint')}
      >
        <input
          className="input"
          inputMode="numeric"
          value={priority}
          onChange={(e) => setPriority(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}

export function RulesSection() {
  const t = useTranslations();
  const errorText = useErrorText();
  const rules = useQuery(RulesDocument);
  const categories = useQuery(CategoriesDocument);
  const accounts = useQuery(AccountsDocument);
  const [remove, removeState] = useMutation(DeleteRuleDocument, REFETCH);
  const [update, moveState] = useMutation(UpdateRuleDocument, REFETCH);
  const [dialog, setDialog] = useState<Dialog>();
  const close = () => {
    setDialog(undefined);
    removeState.reset();
  };

  const options = useMemo(
    () =>
      (categories.data?.categories ?? []).map((c) => ({
        id: c.id,
        label: categoryLabel(c, t),
      })),
    [categories.data, t],
  );
  const accountList = accounts.data?.accounts ?? [];
  const labelOf = (r: Rule) =>
    r.transferAccountId
      ? t('categorization.rules.transferWith', {
          account:
            accountList.find((a) => a.id === r.transferAccountId)?.name ?? '',
        })
      : (options.find((o) => o.id === r.categoryId)?.label ?? '');
  const list = useMemo(() => sortRules(rules.data?.rules ?? []), [rules.data]);

  const move = (id: string, direction: 'up' | 'down') =>
    void Promise.all(
      movePriority(list, id, direction).map((u) =>
        update({ variables: { id: u.id, input: { priority: u.priority } } }),
      ),
    ).catch(() => {});

  return (
    <Section
      title={t('categorization.rules.title')}
      loading={!(rules.data && categories.data) && !rules.error}
      error={rules.error && !rules.data ? errorText(rules.error) : undefined}
      onRetry={() => void rules.refetch()}
      action={
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => setDialog({ kind: 'form' })}
        >
          {t('categorization.rules.add')}
        </button>
      }
    >
      <p className="text-sm text-muted">{t('categorization.rules.intro')}</p>
      {moveState.error ? (
        <p role="alert" className="font-bold text-exp">
          {errorText(moveState.error)}
        </p>
      ) : null}
      {list.length === 0 ? (
        <p className="text-muted">{t('categorization.rules.empty')}</p>
      ) : null}
      <ol>
        {list.map((r, i) => (
          <li key={r.id} className="rowi">
            <span
              className="pill num"
              title={t('categorization.rules.priority')}
            >
              {r.priority}
            </span>
            <div className="grid min-w-[160px] flex-1 gap-0.5">
              <b dir="auto">{r.pattern}</b>
              <span className="text-sm text-muted">
                {t(
                  `categorization.rules.${r.match === 'regex' ? 'regex' : 'contains'}`,
                )}{' '}
                → {labelOf(r)}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              disabled={i === 0 || moveState.loading}
              aria-label={t('categorization.rules.moveUp', { name: r.pattern })}
              onClick={() => move(r.id, 'up')}
            >
              ↑
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={i === list.length - 1 || moveState.loading}
              aria-label={t('categorization.rules.moveDown', {
                name: r.pattern,
              })}
              onClick={() => move(r.id, 'down')}
            >
              ↓
            </button>
            <button
              type="button"
              className="btn btn-sm"
              aria-label={t('common.action.editNamed', { name: r.pattern })}
              onClick={() => setDialog({ kind: 'form', rule: r })}
            >
              {t('common.action.edit')}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              aria-label={t('common.action.deleteNamed', { name: r.pattern })}
              onClick={() => setDialog({ kind: 'delete', rule: r })}
            >
              {t('common.action.delete')}
            </button>
          </li>
        ))}
      </ol>
      {dialog?.kind === 'form' ? (
        <RuleForm
          rule={dialog.rule}
          rules={list}
          categories={options}
          accounts={accountList}
          onClose={close}
        />
      ) : null}
      {dialog?.kind === 'delete' ? (
        <ConfirmDialog
          title={t('categorization.rules.deleteTitle')}
          message={t('categorization.rules.deleteMessage', {
            name: dialog.rule.pattern,
          })}
          confirmLabel={t('common.action.delete')}
          busy={removeState.loading}
          error={removeState.error ? errorText(removeState.error) : undefined}
          onCancel={close}
          onConfirm={() =>
            void remove({ variables: { id: dialog.rule.id } }).then(
              close,
              () => {},
            )
          }
        />
      ) : null}
    </Section>
  );
}
