/**
 * Work that is stored only when its owner says so: the part form and the corrections of an import
 * review. Each names itself here, and every way out of the app asks once before it is lost.
 */
import { t } from '../i18n';
import { confirm, confirmQueue } from './dialogs';

/** Says in one sentence what would be lost, or null when there is nothing. */
type Check = () => string | null;
const checks = new Set<Check>();

/** Returns the function that ends the watch. */
export function watchUnsaved(check: Check): () => void {
  checks.add(check);
  return () => void checks.delete(check);
}

export function unsavedWork(): string[] {
  return [...checks].flatMap((check) => {
    try {
      return check() ?? [];
    } catch {
      // A broken page must not keep the window open.
      return [];
    }
  });
}

/** Fields that save when they are left are left; the focus comes back for whoever stays. */
export function leaveField(): void {
  const field = document.activeElement as HTMLElement | null;
  if (!field || field === document.body) return;
  field.blur();
  field.focus({ preventScroll: true });
}

const questionIsShown = () => !!document.querySelector('[data-confirm]');
let asking: Promise<boolean> | null = null;

/** True when nothing would be lost, or when the owner agrees to lose it. */
export function mayLeave(patience = 1000): Promise<boolean> {
  if (asking) return asking;
  const lost = unsavedWork();
  if (!lost.length) return Promise.resolve(true);
  // A question that is still open gives way, which answers it with no.
  for (const open of confirmQueue.value) open.resolve(false);
  const answer = confirm({ title: t('unsaved.title'), body: lost.join(' '), confirmLabel: t('unsaved.confirm'), cancelLabel: t('unsaved.keep'), danger: true });
  // Nobody can answer a question that a broken page does not show.
  const notShown = new Promise<boolean>((resolve) => {
    setTimeout(() => { if (!questionIsShown()) resolve(true); }, patience);
  });
  asking = Promise.race([answer, notShown]).finally(() => { asking = null; });
  return asking;
}
