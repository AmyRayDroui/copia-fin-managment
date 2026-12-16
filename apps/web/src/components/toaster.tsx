'use client';

import { useTranslations } from 'next-intl';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  addToast,
  removeToast,
  TOAST_MS,
  type Toast,
  type ToastKind,
} from '../lib/toast';

const ToastContext = createContext<{
  push: (kind: ToastKind, message: string) => void;
}>({ push: () => {} });
export const useToast = () => useContext(ToastContext);

function ToastItem({
  toast,
  onDismiss,
}: {
  toast: Toast;
  onDismiss: (id: number) => void;
}) {
  const t = useTranslations();
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(toast.id), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast.id, onDismiss]);
  return (
    // Failures interrupt (alert); successes are announced politely (status).
    <div
      role={toast.kind === 'error' ? 'alert' : 'status'}
      className={`toast toast-${toast.kind}`}
    >
      <span>{toast.message}</span>
      <button
        type="button"
        aria-label={t('common.action.dismiss')}
        onClick={() => onDismiss(toast.id)}
      >
        ×
      </button>
    </div>
  );
}

/** Transient messages: auto-dismiss after TOAST_MS, dismissible, announced to screen readers. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<readonly Toast[]>([]);
  const nextId = useRef(0);
  const dismiss = useCallback(
    (id: number) => setToasts((list) => removeToast(list, id)),
    [],
  );
  const push = useCallback((kind: ToastKind, message: string) => {
    const id = ++nextId.current;
    setToasts((list) => addToast(list, { id, kind, message }));
  }, []);
  const value = useMemo(() => ({ push }), [push]);
  return (
    <ToastContext value={value}>
      {children}
      <div className="toasts">
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext>
  );
}
