/**
 * Text that saves itself: a moment after the last key, when the field is left, and before the window
 * closes (App.tsx calls `flushAll`). What was typed is never waiting for a click somewhere else.
 */
export interface Autosave<T> {
  /** Remembers the newest value and saves it after a short pause. */
  change(value: T): void;
  /** Saves what is waiting now; resolves when that is done. */
  flush(): Promise<void>;
}

const waiting = new Set<() => Promise<void>>();
const running = new Set<Promise<unknown>>();

/** Something being written that `flushAll` waits for as well. */
export function holdOpen<T>(work: Promise<T>): Promise<T> {
  running.add(work);
  const done = () => void running.delete(work);
  work.then(done, done);
  return work;
}

/**
 * `save` runs one at a time, so an older text can never land after a newer one. When it fails,
 * `onError` hears about it and the text keeps waiting for the next change, flush or closing.
 */
export function autosave<T>(save: (value: T) => Promise<unknown>, onError: (e: unknown) => void, delay = 800): Autosave<T> {
  let next: { value: T } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last: Promise<void> = Promise.resolve();
  const flush = (): Promise<void> => {
    clearTimeout(timer);
    last = last.then(async () => {
      const now = next;
      next = null;
      if (!now) return;
      try {
        await save(now.value);
      } catch (e) {
        next ??= now;
        onError(e);
      }
      if (!next) waiting.delete(flush);
    });
    return last;
  };
  return {
    change(value) {
      next = { value };
      waiting.add(flush);
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), delay);
    },
    flush,
  };
}

/** Saves everything that is still waiting, but holds the caller up for `limit` ms at most. */
export async function flushAll(limit = 4000): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => { timer = setTimeout(resolve, limit); });
  await Promise.race([Promise.allSettled([...running, ...[...waiting].map((flush) => flush())]), late]);
  clearTimeout(timer);
}
