/**
 * What can be taken back, newest last. A notice offers Undo for a few seconds; Ctrl+Z runs the same
 * step after the notice is gone. Each step runs once.
 */
import { computed, signal } from '@preact/signals';

export interface UndoStep {
  label: string;
  run: () => void | Promise<void>;
}

const steps = signal<UndoStep[]>([]);
const KEPT = 20;
/** Runs one after the other: a second Ctrl+Z waits until the first step is written. */
let last: Promise<void> = Promise.resolve();

export const nextUndo = computed(() => steps.value[steps.value.length - 1] ?? null);

export function rememberUndo(label: string, run: UndoStep['run']): UndoStep {
  const step = { label, run };
  steps.value = [...steps.value, step].slice(-KEPT);
  return step;
}

export function runUndo(step: UndoStep | null = nextUndo.value): Promise<void> {
  if (!step || !steps.value.includes(step)) return last;
  steps.value = steps.value.filter((s) => s !== step);
  last = last.then(() => step.run()).catch(() => {});
  return last;
}

/** Another inventory is in place: the steps belong to the one before. */
export function forgetUndo(): void {
  steps.value = [];
}
