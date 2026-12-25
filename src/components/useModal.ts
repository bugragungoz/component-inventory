import { useLayoutEffect, useRef } from 'preact/hooks';
import { tableRow } from './focus';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The behaviour of every window over the page: focus moves in and is trapped, Escape closes the topmost one, focus returns. */
export function useModal(onClose: () => void, { busy = false, initialFocus }: { busy?: boolean; initialFocus?: string | undefined } = {}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  // Layout effect: focus moves in before the first paint, so a key pressed right away reaches the dialog.
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const box = ref.current!;
    const first = (initialFocus && box.querySelector<HTMLElement>(initialFocus)) || box.querySelector<HTMLElement>('[data-autofocus]') ||
      box.querySelector<HTMLElement>('.bg-dialog-body ' + FOCUSABLE) || box.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    const topmost = () => {
      const scrims = document.querySelectorAll('.bg-scrim');
      return scrims[scrims.length - 1] === box.parentElement;
    };
    const focusable = () => [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
    // Escape is heard on the document (wherever focus is) but only by the topmost dialog.
    const onDocKey = (e: KeyboardEvent) => {
      // A click beside the dialog can leave the focus outside, where the trap below does not hear Tab.
      if (e.key === 'Tab' && topmost() && !box.contains(document.activeElement)) {
        e.preventDefault();
        const items = focusable();
        (e.shiftKey ? items[items.length - 1] : items[0])?.focus();
        return;
      }
      if (e.key !== 'Escape' || !topmost()) return;
      e.stopPropagation();
      e.preventDefault();
      if (!busyRef.current) closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) return;
      const firstEl = items[0]!;
      const lastEl = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === firstEl) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault();
        firstEl.focus();
      }
    };
    document.addEventListener('keydown', onDocKey, true);
    box.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onDocKey, true);
      box.removeEventListener('keydown', onKey);
      // What was done in the dialog can take its opener out of the table.
      if (opener && !opener.isConnected) tableRow()?.focus({ preventScroll: true });
      else opener?.focus?.();
    };
  }, []);
  return ref;
}
