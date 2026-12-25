import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { confirm, confirmQueue } from './dialogs';
import { mayLeave, unsavedWork, watchUnsaved } from './unsaved';

let shown = true;
beforeEach(() => {
  vi.useFakeTimers();
  shown = true;
  vi.stubGlobal('document', { querySelector: () => (shown ? {} : null) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  confirmQueue.value = [];
});

describe('unsaved work', () => {
  it('asks nothing when there is none', async () => {
    const stop = watchUnsaved(() => null);
    expect(await mayLeave()).toBe(true);
    expect(confirmQueue.value).toEqual([]);
    stop();
  });

  it('asks once for everything, also when the window is closed twice', async () => {
    const stops = [watchUnsaved(() => 'The form.'), watchUnsaved(() => 'The review.')];
    const answers = [mayLeave(), mayLeave()];
    expect(confirmQueue.value.map((q) => q.body)).toEqual(['The form. The review.']);
    confirmQueue.value[0]!.resolve(false);
    expect(await Promise.all(answers)).toEqual([false, false]);
    const again = mayLeave();
    confirmQueue.value[0]!.resolve(true);
    expect(await again).toBe(true);
    stops.forEach((stop) => stop());
  });

  it('takes the place of a question that is open', async () => {
    const stop = watchUnsaved(() => 'The form.');
    const other = confirm({ title: 'Discard?', body: '', confirmLabel: 'Yes', cancelLabel: 'No' });
    const leaving = mayLeave();
    expect(await other).toBe(false);
    expect(confirmQueue.value).toHaveLength(1);
    confirmQueue.value[0]!.resolve(false);
    expect(await leaving).toBe(false);
    stop();
  });

  it('does not hold the window when the page is broken', async () => {
    const stops = [watchUnsaved(() => { throw new Error('broken'); }), watchUnsaved(() => 'The form.')];
    expect(unsavedWork()).toEqual(['The form.']);
    shown = false;
    const leaving = mayLeave();
    await vi.advanceTimersByTimeAsync(1000);
    expect(await leaving).toBe(true);
    stops.forEach((stop) => stop());
  });
});
