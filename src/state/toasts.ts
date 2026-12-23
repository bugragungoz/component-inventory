/** Snackbar stack: short confirmations with an optional action (Undo). Errors stay until closed. */
import { signal } from '@preact/signals';

export type ToastTone = 'info' | 'ok' | 'warn';

export interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
  actionLabel?: string | undefined;
  onAction?: (() => void | Promise<void>) | undefined;
  /** ms; 0 keeps it until closed. */
  duration: number;
}

export const toasts = signal<Toast[]>([]);
let next = 1;

export function dismissToast(id: number): void {
  toasts.value = toasts.value.filter((t) => t.id !== id);
}

/**
 * Shows a notice. The same notice again (same words, no action) replaces the one on screen and
 * starts its time again, so repeats do not stack up over the buttons. From the fifth on the oldest
 * go early, but never one with an action (its Undo would be lost) or one that waits to be closed.
 */
export function toast(message: string, opts: Partial<Omit<Toast, 'id' | 'message'>> = {}): number {
  const id = next++;
  const tone = opts.tone ?? 'info';
  const duration = opts.duration ?? (tone === 'warn' ? 0 : opts.actionLabel ? 8000 : 4000);
  const others = opts.actionLabel ? toasts.value : toasts.value.filter((x) => x.actionLabel || x.message !== message || x.tone !== tone);
  const early = others.filter((x) => x.duration > 0 && !x.actionLabel).slice(0, Math.max(0, others.length - 3));
  toasts.value = [...others.filter((x) => !early.includes(x)), { id, message, tone, duration, actionLabel: opts.actionLabel, onAction: opts.onAction }];
  if (duration > 0) setTimeout(() => dismissToast(id), duration);
  return id;
}
