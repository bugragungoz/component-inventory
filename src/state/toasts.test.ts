import { afterEach, describe, expect, it, vi } from 'vitest';
import { holdToast, releaseToast, toast, toasts, toastWithUndo } from './toasts';
import { forgetUndo, nextUndo, runUndo } from './undo';

const messages = () => toasts.value.map((x) => x.message);

afterEach(() => {
  toasts.value = [];
  forgetUndo();
  vi.useRealTimers();
});

describe('toast', () => {
  it('shows the same notice once, with its time started again', () => {
    vi.useFakeTimers();
    toast('Another list from the extension is waiting.');
    vi.advanceTimersByTime(3000);
    toast('Another list from the extension is waiting.');
    expect(toasts.value).toHaveLength(1);
    vi.advanceTimersByTime(4000);
    expect(toasts.value).toHaveLength(1);
    vi.advanceTimersByTime(1000);
    expect(toasts.value).toHaveLength(0);
  });

  it('shows one timed notice: a new one takes the place of the last', () => {
    toast('Saved');
    toast('Deleted LM7805', { actionLabel: 'Undo', onAction: () => {} });
    expect(messages()).toEqual(['Deleted LM7805']);
  });

  it('keeps a warning until it is closed, beside the timed notice', () => {
    vi.useFakeTimers();
    toast('Not saved', { tone: 'warn' });
    toast('Not saved', { tone: 'warn' });
    toast('First');
    toast('Second');
    expect(messages()).toEqual(['Not saved', 'Second']);
    vi.advanceTimersByTime(60_000);
    expect(messages()).toEqual(['Not saved']);
  });

  it('does not take a notice away while it is held', () => {
    vi.useFakeTimers();
    const id = toast('Deleted LM7805');
    holdToast(id);
    vi.advanceTimersByTime(60_000);
    expect(messages()).toEqual(['Deleted LM7805']);
    releaseToast(id);
    vi.advanceTimersByTime(5000);
    expect(messages()).toEqual([]);
  });
});

describe('undo after the notice is gone', () => {
  it('takes back the newest step first, each once', async () => {
    vi.useFakeTimers();
    const done: string[] = [];
    toastWithUndo('Deleted A', 'Undo', () => { done.push('A'); });
    toastWithUndo('Deleted B', 'Undo', () => { done.push('B'); });
    vi.advanceTimersByTime(60_000);
    expect(messages()).toEqual([]);
    await runUndo(nextUndo.value!);
    await runUndo(nextUndo.value!);
    expect(done).toEqual(['B', 'A']);
    expect(nextUndo.value).toBeFalsy();
  });

  it('is used up by the button of its notice', async () => {
    let times = 0;
    toastWithUndo('Deleted A', 'Undo', () => { times += 1; });
    await toasts.value[0]!.onAction!();
    expect(times).toBe(1);
    expect(nextUndo.value).toBeFalsy();
    expect(messages()).toEqual([]);
  });

  it('keeps every step of the session', async () => {
    const done: number[] = [];
    for (let i = 0; i < 60; i += 1) toastWithUndo(`Deleted ${i}`, 'Undo', () => { done.push(i); });
    while (nextUndo.value) await runUndo();
    expect(done).toEqual(Array.from({ length: 60 }, (_, i) => 59 - i));
  });

  it('keeps a step that did not work but may later, in its place', async () => {
    const done: string[] = [];
    let locked = true;
    toastWithUndo('Deleted A', 'Undo', () => { done.push('A'); });
    toastWithUndo('Deleted B', 'Undo', () => {
      if (locked) return { message: 'Locked', actionLabel: 'Try again' };
      done.push('B');
    });
    // Two presses in a row: the second one must not go past the step that stayed.
    void runUndo();
    await runUndo();
    expect(done).toEqual([]);
    expect(nextUndo.value?.label).toBe('Deleted B');
    expect(messages()).toEqual(['Locked']);
    locked = false;
    toastWithUndo('Deleted C', 'Undo', () => { done.push('C'); });
    await runUndo();
    await toasts.value.find((x) => x.message === 'Locked')!.onAction!();
    await runUndo();
    expect(done).toEqual(['C', 'B', 'A']);
    expect(messages()).toEqual([]);
  });

  it('does not keep a step of an inventory that is gone', async () => {
    toastWithUndo('Deleted A', 'Undo', () => { forgetUndo(); return { message: 'Locked', actionLabel: 'Try again' }; });
    await runUndo();
    expect(nextUndo.value).toBeFalsy();
  });
});
