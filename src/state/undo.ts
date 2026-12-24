/**
 * What can be taken back, newest last. A notice offers Undo for a few seconds; Ctrl+Z runs the same
 * step after the notice is gone. Each step runs once.
 */
import { computed, signal } from '@preact/signals';

export interface UndoStep {
  label: string;
  /** False when nothing was taken back, for a reason that may pass: the step then stays. */
  run: () => void | boolean | Promise<void | boolean>;
  /** Counts up; a step that stays goes back to its place. */
  order: number;
}

/** All of the session: a part that was deleted alone is in no backup, so its step must not get lost. */
const steps = signal<UndoStep[]>([]);
/** Runs one after the other: a second Ctrl+Z waits until the first step is written. */
let last: Promise<void> = Promise.resolve();
let next = 1;
let failures = 0;
/** Steps before this one belong to an inventory that is gone. */
let first = 1;

export const nextUndo = computed(() => steps.value[steps.value.length - 1] ?? null);

export function rememberUndo(label: string, run: UndoStep['run']): UndoStep {
  const step = { label, run, order: next++ };
  steps.value = [...steps.value, step];
  return step;
}

export function runUndo(step: UndoStep | null = nextUndo.value): Promise<void> {
  if (!step || !steps.value.includes(step)) return last;
  steps.value = steps.value.filter((s) => s !== step);
  const asked = failures;
  last = last.then(async () => {
    // Asked for on top of a step that then stayed: that one goes first.
    if (failures === asked && await step.run() !== false) return;
    failures += 1;
    if (step.order >= first) steps.value = [...steps.value, step].sort((a, b) => a.order - b.order);
  }).catch(() => {});
  return last;
}

/** Another inventory is in place: the steps belong to the one before. */
export function forgetUndo(): void {
  steps.value = [];
  first = next;
}
