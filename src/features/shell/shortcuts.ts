/** Keyboard shortcuts of the whole app. The list for people is `SHORTCUTS` in SmallDialogs.tsx. */
import { useEffect } from 'preact/hooks';
import { t } from '../../i18n';
import { toast } from '../../state/toasts';
import { commandsOpen, editing, settingsOpen, shortcutsOpen, view } from '../../state/ui';
import { nextUndo, runUndo } from '../../state/undo';
import { stepInterfaceSize, toggleFullscreen } from '../../state/window';
import { errorMessage } from '../inventory/labels';
import { focusSearch, openExport } from './commands';

function typing(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

const resize = (step: 1 | -1 | 0) => () => void stepInterfaceSize(step).catch((e: unknown) => toast(errorMessage(e), { tone: 'warn' }));

/** Work everywhere, over an open dialog as well. */
const ALWAYS: Record<string, () => void> = {
  F11: () => void toggleFullscreen(),
  'Ctrl++': resize(1),
  'Ctrl+=': resize(1),
  'Ctrl+-': resize(-1),
  'Ctrl+0': resize(0),
};

const ON_THE_PAGE: Record<string, () => void> = {
  'Ctrl+k': () => { commandsOpen.value = true; },
  'Ctrl+,': () => { settingsOpen.value = 'appearance'; },
  'Ctrl+f': focusSearch,
  'Ctrl+n': () => { editing.value = 'new'; },
  'Ctrl+i': () => { view.value = 'import'; },
  'Ctrl+o': () => { view.value = 'import'; },
  'Ctrl+e': openExport,
  F1: () => { shortcutsOpen.value = true; },
};

/** Only while no field has the focus: there these are letters, or belong to the text. */
const NOT_WHILE_TYPING: Record<string, () => void> = {
  '/': focusSearch,
  '?': () => { shortcutsOpen.value = true; },
  'Ctrl+z': () => {
    if (nextUndo.value) void runUndo();
    else toast(t('menu.nothingToUndo'));
  },
};

export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (e.altKey) return;
      const key = `${mod ? 'Ctrl+' : ''}${e.key.length === 1 ? e.key.toLowerCase() : e.key}`;
      const run = ALWAYS[key]
        ?? (document.querySelector('.bg-scrim') ? undefined : ON_THE_PAGE[key] ?? (typing(e) || (mod && e.shiftKey) ? undefined : NOT_WHILE_TYPING[key]));
      if (!run) return;
      e.preventDefault();
      // A key that is held only sizes the interface further.
      if (!e.repeat || key in ALWAYS && key !== 'F11') run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
