import type { RefObject } from 'preact';
import { useLayoutEffect } from 'preact/hooks';

/** The row of the inventory table that Tab reaches. */
export const tableRow = () => document.querySelector<HTMLElement>('.table [data-row][tabindex="0"]');

/**
 * Focus that would fall to the page when what had it in `box` goes away: `back` says where it goes
 * instead. Nothing scrolls, so the owner stays where he was looking.
 */
export function useFocusBack(box: RefObject<HTMLElement>, back: () => HTMLElement | null = tableRow): void {
  const lost = () => document.activeElement === document.body;
  const give = () => back()?.focus({ preventScroll: true });
  // Read before the change is in the page.
  const had = !!box.current?.contains(document.activeElement);
  useLayoutEffect(() => { if (had && lost()) give(); });
  useLayoutEffect(() => () => {
    // The box itself goes. The rest of the page may still change in the same turn.
    if (box.current?.contains(document.activeElement)) requestAnimationFrame(() => { if (lost()) give(); });
  }, []);
}
