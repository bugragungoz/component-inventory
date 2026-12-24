/**
 * Notices above the status bar. One at a time: a new one takes the place of the last. A warning is the
 * exception; it stays until it is closed. What an Undo in a notice does stays reachable with Ctrl+Z.
 */
import { signal } from '@preact/signals';
import { rememberUndo, runUndo } from './undo';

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

const SHOWN_MS = 5000;

export const toasts = signal<Toast[]>([]);
let next = 1;
const timers = new Map<number, ReturnType<typeof setTimeout>>();

export function dismissToast(id: number): void {
  clearTimeout(timers.get(id));
  timers.delete(id);
  toasts.value = toasts.value.filter((t) => t.id !== id);
}

/** While the pointer or the focus is on a notice it does not go away. */
export function holdToast(id: number): void {
  clearTimeout(timers.get(id));
  timers.delete(id);
}

/** Starts the time of a notice (again). */
export function releaseToast(id: number): void {
  const t = toasts.value.find((x) => x.id === id);
  clearTimeout(timers.get(id));
  if (t && t.duration > 0) timers.set(id, setTimeout(() => dismissToast(id), t.duration));
}

export function toast(message: string, opts: Partial<Omit<Toast, 'id' | 'message'>> = {}): number {
  const id = next++;
  const tone = opts.tone ?? 'info';
  const duration = opts.duration ?? (tone === 'warn' ? 0 : SHOWN_MS);
  const gone = (x: Toast) => (duration > 0 && x.duration > 0) || (!opts.actionLabel && !x.actionLabel && x.message === message && x.tone === tone);
  for (const x of toasts.value.filter(gone)) dismissToast(x.id);
  toasts.value = [...toasts.value, { id, message, tone, duration, actionLabel: opts.actionLabel, onAction: opts.onAction }];
  releaseToast(id);
  return id;
}

/** What is said when an undo did not work but may later: the step stays, and this notice offers it too. */
export interface UndoAgain {
  message: string;
  actionLabel: string;
}

/** Says what was done and offers to take it back, here and with Ctrl+Z. */
export function toastWithUndo(message: string, actionLabel: string, undo: () => void | UndoAgain | Promise<void | UndoAgain>): number {
  const onAction = () => runUndo(step);
  const step = rememberUndo(message, async () => {
    dismissToast(id);
    const again = await undo();
    if (again) id = toast(again.message, { tone: 'warn', actionLabel: again.actionLabel, onAction });
    return !again;
  });
  let id = toast(message, { tone: 'ok', actionLabel, onAction });
  return id;
}
