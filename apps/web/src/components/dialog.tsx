'use client';

import { useTranslations } from 'next-intl';
import {
  cloneElement,
  useEffect,
  useId,
  useRef,
  type FormEvent,
  type ReactElement,
  type ReactNode,
} from 'react';

/** Modal built on the native <dialog>: focus trap, Esc, backdrop and focus return come from the browser. */
export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el || el.open) return;
    // jsdom (unit tests) has no showModal.
    if (typeof el.showModal === 'function') el.showModal();
    else el.setAttribute('open', '');
  }, []);
  return (
    <dialog
      ref={ref}
      className="dlg"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="grid gap-4">
        <h2 id={titleId} className="text-lg font-extrabold">
          {title}
        </h2>
        {children}
      </div>
    </dialog>
  );
}

/** A form in a dialog: the one pattern every create / edit action in settings uses. */
export function FormDialog({
  title,
  submitLabel,
  onSubmit,
  onCancel,
  busy,
  error,
  valid = true,
  danger = false,
  children,
}: {
  title: string;
  submitLabel: string;
  onSubmit: () => void;
  onCancel: () => void;
  busy: boolean;
  error?: string | undefined;
  /** False keeps the submit button off. */
  valid?: boolean;
  /** For what cannot be undone. */
  danger?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };
  return (
    <Dialog title={title} onClose={onCancel}>
      <form onSubmit={submit} className="grid gap-3.5">
        {children}
        {error ? (
          <p role="alert" className="font-bold text-exp">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2.5">
          <button type="button" className="btn" onClick={onCancel}>
            {t('common.action.cancel')}
          </button>
          <button
            type="submit"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            disabled={busy || !valid}
          >
            {submitLabel}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
  busy,
  error,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy: boolean;
  error?: string | undefined;
}) {
  const t = useTranslations();
  return (
    <Dialog title={title} onClose={onCancel}>
      <p>{message}</p>
      {error ? (
        <p role="alert" className="font-bold text-exp">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2.5">
        <button type="button" className="btn" onClick={onCancel}>
          {t('common.action.cancel')}
        </button>
        <button
          type="button"
          className="btn btn-danger"
          disabled={busy}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}

/** A labelled form control; the hint is announced as its description, not as part of its name. */
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactElement<{ id?: string; 'aria-describedby'?: string }>;
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5 text-sm">
      <label htmlFor={id} className="font-bold">
        {label}
      </label>
      {cloneElement(children, {
        id,
        'aria-describedby': hint ? `${id}-hint` : undefined,
      })}
      {hint ? (
        <span id={`${id}-hint`} className="font-medium text-muted">
          {hint}
        </span>
      ) : null}
    </div>
  );
}
