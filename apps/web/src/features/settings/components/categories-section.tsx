'use client';

import { useMutation, useQuery } from '@apollo/client/react';
import {
  CategoriesDocument,
  CreateCategoryDocument,
  DeleteCategoryDocument,
  UpdateCategoryDocument,
  type CategoriesQuery,
} from '@hl/ledger/client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog, Field, FormDialog } from '../../../components/dialog';
import { useErrorText } from '../../../lib/use-error-text';
import { categoryLabel } from '../../insights/lib/labels';
import { isColor } from '../lib/forms';
import { Section } from './section';

type Category = CategoriesQuery['categories'][number];
type Dialog =
  | { kind: 'form'; category?: Category }
  | { kind: 'delete'; category: Category };

const REFETCH = { refetchQueries: ['Categories'], awaitRefetchQueries: true };
const KINDS = ['expense', 'income'] as const;

function CategoryForm({
  category,
  onClose,
}: {
  category?: Category;
  onClose: () => void;
}) {
  const t = useTranslations();
  const errorText = useErrorText();
  const [create, createState] = useMutation(CreateCategoryDocument, REFETCH);
  const [update, updateState] = useMutation(UpdateCategoryDocument, REFETCH);
  const [name, setName] = useState(category?.name ?? '');
  const [kind, setKind] = useState<string>(category?.kind ?? KINDS[0]);
  const [color, setColor] = useState(category?.color ?? '#3f9a63');
  const [invalid, setInvalid] = useState<string>();
  const state = category ? updateState : createState;

  const submit = () => {
    if (name.trim() === '' || !isColor(color)) {
      setInvalid(t('ledger.errors.INVALID_CATEGORY'));
      return;
    }
    setInvalid(undefined);
    const run = category
      ? update({
          variables: { id: category.id, input: { name: name.trim(), color } },
        })
      : create({ variables: { input: { name: name.trim(), kind, color } } });
    void run.then(onClose, () => {});
  };

  return (
    <FormDialog
      title={
        category ? t('ledger.manage.editTitle') : t('ledger.manage.newTitle')
      }
      submitLabel={t('common.action.save')}
      onSubmit={submit}
      onCancel={onClose}
      busy={state.loading}
      error={invalid ?? (state.error ? errorText(state.error) : undefined)}
    >
      <Field label={t('ledger.manage.name')}>
        <input
          className="input"
          value={name}
          maxLength={60}
          aria-required="true"
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      {category ? null : (
        <Field label={t('ledger.manage.kind')}>
          <select
            className="input"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`ledger.manage.${k}`)}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label={t('ledger.manage.color')}>
        <input
          className="input !p-1"
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}

export function CategoriesSection() {
  const t = useTranslations();
  const errorText = useErrorText();
  const categories = useQuery(CategoriesDocument);
  const [remove, removeState] = useMutation(DeleteCategoryDocument, {
    ...REFETCH,
    // The category's budgets and rules went with it: their sections must not show cached rows.
    update: (cache) => {
      cache.evict({ fieldName: 'rules' });
      cache.evict({ fieldName: 'budgets' });
    },
  });
  const [dialog, setDialog] = useState<Dialog>();
  const close = () => {
    setDialog(undefined);
    removeState.reset();
  };
  const list = categories.data?.categories ?? [];
  return (
    <Section
      title={t('ledger.manage.title')}
      loading={!categories.data && !categories.error}
      error={
        categories.error && !categories.data
          ? errorText(categories.error)
          : undefined
      }
      onRetry={() => void categories.refetch()}
      action={
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => setDialog({ kind: 'form' })}
        >
          {t('ledger.manage.add')}
        </button>
      }
    >
      <ul>
        {list.map((c) => {
          const label = categoryLabel(c, t);
          const locked = c.systemKey !== null;
          return (
            <li key={c.id} className="rowi">
              <i
                className="swatch"
                style={{ background: c.color }}
                aria-hidden="true"
              />
              <b className="flex-1">{label}</b>
              <span className="pill">
                {t(
                  `ledger.manage.${c.kind === 'income' ? 'income' : 'expense'}`,
                )}
              </span>
              {locked ? (
                <span className="text-sm text-muted">
                  {t('ledger.manage.builtIn')}
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-label={t('common.action.editNamed', { name: label })}
                    onClick={() => setDialog({ kind: 'form', category: c })}
                  >
                    {t('common.action.edit')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-label={t('common.action.deleteNamed', { name: label })}
                    onClick={() => setDialog({ kind: 'delete', category: c })}
                  >
                    {t('common.action.delete')}
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {dialog?.kind === 'form' ? (
        <CategoryForm category={dialog.category} onClose={close} />
      ) : null}
      {dialog?.kind === 'delete' ? (
        <ConfirmDialog
          title={t('ledger.manage.deleteTitle')}
          message={t('ledger.manage.deleteMessage', {
            name: categoryLabel(dialog.category, t),
          })}
          confirmLabel={t('common.action.delete')}
          busy={removeState.loading}
          error={removeState.error ? errorText(removeState.error) : undefined}
          onCancel={close}
          onConfirm={() =>
            void remove({ variables: { id: dialog.category.id } }).then(
              close,
              () => {},
            )
          }
        />
      ) : null}
    </Section>
  );
}
