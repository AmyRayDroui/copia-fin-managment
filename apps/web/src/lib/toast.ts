export type ToastKind = 'success' | 'error';

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

/** How long a toast stays before it dismisses itself. */
export const TOAST_MS = 8000;
/** Older toasts go first when more than this many pile up. */
export const MAX_TOASTS = 4;

export function addToast(
  list: readonly Toast[],
  toast: Toast,
): readonly Toast[] {
  return [...list, toast].slice(-MAX_TOASTS);
}

export const removeToast = (list: readonly Toast[], id: number) =>
  list.filter((t) => t.id !== id);
