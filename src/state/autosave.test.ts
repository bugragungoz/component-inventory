import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { autosave, flushAll, holdOpen } from './autosave';

describe('text that saves itself', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('writes the newest text once, a moment after the last key', async () => {
    const saved: string[] = [];
    const notes = autosave(async (v: string) => { saved.push(v); }, () => {}, 500);
    notes.change('a');
    await vi.advanceTimersByTimeAsync(400);
    notes.change('ab');
    await vi.advanceTimersByTimeAsync(400);
    expect(saved).toEqual([]);
    await vi.advanceTimersByTimeAsync(100);
    expect(saved).toEqual(['ab']);
  });

  it('writes what is waiting before the window closes', async () => {
    const saved: string[] = [];
    const notes = autosave(async (v: string) => { saved.push(v); }, () => {});
    notes.change('last words');
    await flushAll();
    expect(saved).toEqual(['last words']);
    await flushAll();
    expect(saved, 'nothing is written twice').toEqual(['last words']);
  });

  it('never lets an older text land after a newer one', async () => {
    const saved: string[] = [];
    const slowFirst = async (v: string) => {
      await new Promise((r) => setTimeout(r, v === 'old' ? 300 : 0));
      saved.push(v);
    };
    const notes = autosave(slowFirst, () => {}, 10);
    notes.change('old');
    await vi.advanceTimersByTimeAsync(20);
    notes.change('new');
    await vi.advanceTimersByTimeAsync(1000);
    expect(saved).toEqual(['old', 'new']);
  });

  it('keeps the text when saving fails and tries again', async () => {
    const saved: string[] = [];
    const errors: string[] = [];
    let broken = true;
    const notes = autosave(async (v: string) => {
      if (broken) throw new Error('disk full');
      saved.push(v);
    }, (e) => errors.push((e as Error).message));
    notes.change('important');
    await notes.flush();
    expect([errors, saved]).toEqual([['disk full'], []]);
    broken = false;
    await flushAll();
    expect(saved).toEqual(['important']);
  });

  it('does not hold the window forever', async () => {
    const notes = autosave(() => new Promise(() => {}), () => {});
    notes.change('stuck');
    let closed = false;
    void flushAll(2000).then(() => { closed = true; });
    await vi.advanceTimersByTimeAsync(1999);
    expect(closed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(closed).toBe(true);
  });
});

describe('something that is being written when the window closes', () => {
  it('is waited for, also when it fails', async () => {
    let done!: () => void;
    let fail!: (e: Error) => void;
    const first = holdOpen(new Promise<void>((resolve) => { done = resolve; }));
    const second = holdOpen(new Promise<void>((_, reject) => { fail = reject; }));
    second.catch(() => {});
    let closed = false;
    const closing = flushAll().then(() => { closed = true; });
    done();
    await first;
    await Promise.resolve();
    expect(closed).toBe(false);
    fail(new Error('disk'));
    await closing;
    expect(closed).toBe(true);
  });
});
