/**
 * Part actions shared by the table, the detail panel and the selection bar. What can be
 * taken back is done at once and offers Undo; a question comes only before parts go that are not in view.
 */
import { api } from '../../api/commands';
import { toAppError } from '../../api/invoke';
import type { BackedChange, Component, ComponentInput } from '../../api/types';
import { t } from '../../i18n';
import { confirm } from '../../state/dialogs';
import { components, loadInventory, refreshUsage, removeLocal, selectedElsewhere, upsertLocal, usage } from '../../state/inventory';
import { toast, toastWithUndo } from '../../state/toasts';
import { detailId, editing, newPartDraft, view } from '../../state/ui';
import { codesOf, errorMessage } from './labels';

/** Deletes and offers Undo (the same ids and BOM lines come back). */
export async function askDelete(list: Component[]): Promise<boolean> {
  if (!list.length) return false;
  // Deleting is taken back with Undo, so it asks only when parts would go that are not on the screen.
  const hidden = selectedElsewhere.value.filter((c) => list.some((x) => x.id === c.id));
  if (hidden.length) {
    const used = list.filter((c) => usage.value.has(c.id)).length;
    const ok = await confirm({
      title: t('delete.title', { count: list.length }),
      body: [
        ...(list.length > 1
          ? [t('delete.bodyMany', { codes: codesOf(list, 5) }), t('selection.hiddenCodes', { count: hidden.length, codes: codesOf(hidden, 5) }), used ? t('delete.bodyUsed', { count: used }) : '']
          : [t('delete.bodyOne', { code: codesOf(list) }), t('delete.bodyHiddenOne'), used ? t('delete.bodyUsedOne') : '']),
        t('delete.bodyUndo'),
      ].filter(Boolean).join(' '),
      confirmLabel: t('delete.confirm'),
      cancelLabel: t('common.cancel'),
      danger: true,
    });
    if (!ok) return false;
  }
  try {
    const snapshot = await api.deleteComponents(list.map((c) => c.id));
    removeLocal(list.map((c) => c.id));
    if (detailId.value !== null && list.some((c) => c.id === detailId.value)) detailId.value = null;
    if (snapshot.bom_rows.length) void refreshUsage().catch(() => {});
    offerUndo(t('delete.done', { count: list.length, codes: codesOf(list) }), () => api.restoreComponents(snapshot), async (report) => {
      await loadInventory();
      toast(report.skipped.length ? t('delete.restoredSkipped', { count: report.skipped.length }) : t('delete.restored', { count: list.length, codes: codesOf(list) }),
        { tone: report.skipped.length ? 'warn' : 'ok' });
    });
    return true;
  } catch (e) {
    toast(errorMessage(e), { tone: 'warn' });
    return false;
  }
}

/** Errors that may be gone at the next try: a locked or full disk, a file another program holds. */
const MAY_PASS = new Set(['database', 'file', 'internal']);

/**
 * Says what was done and offers Undo: `takeBack` writes it, `undone` shows it. When the write fails for
 * a reason that may pass, the step stays and can be tried again. The core refuses to go back to a backup
 * once something else was written since; the owner is then sent to the backups.
 */
export function offerUndo<T>(message: string, takeBack: () => Promise<T>, undone: (result: T) => void | Promise<void>): void {
  toastWithUndo(message, t('common.undo'), async () => {
    let result: T;
    try {
      result = await takeBack();
    } catch (e) {
      const { code } = toAppError(e);
      const failed = t('projects.undoFailed', { error: errorMessage(e) });
      if (MAY_PASS.has(code)) return { message: failed, actionLabel: t('common.retry') };
      if (code !== 'conflict') toast(failed, { tone: 'warn' });
      else toast(t('undo.changedSince'), { tone: 'warn', actionLabel: t('nav.backups'), onAction: () => { view.value = 'backups'; } });
      return undefined;
    }
    try {
      await undone(result);
    } catch (e) {
      toast(errorMessage(e), { tone: 'warn' });
    }
    return undefined;
  });
}

/** Says what a bulk change did and offers Undo. `undone` puts back what the screen changed along with it. */
export function bulkDone(message: string, done: BackedChange, undone?: () => void): void {
  offerUndo(message, () => api.undoBulk(done), async () => {
    await loadInventory();
    undone?.();
    toast(t('undo.done'), { tone: 'ok' });
  });
}

/** Saves a new or edited part and puts it in the table without a reload. */
export async function savePart(input: ComponentInput): Promise<Component> {
  const saved = await api.saveComponent(input);
  upsertLocal(saved);
  return saved;
}

/** The most pieces of one part that the core stores (MAX_QUANTITY); adding stops there without a word. */
export const MAX_QUANTITY = 999_999_999;

/** Adds (or takes away) pieces; the movement log records it. False, after a notice, when nothing was written. */
export async function adjustQuantity(c: Component, delta: number): Promise<boolean> {
  if (!delta) return true;
  try {
    upsertLocal(await api.adjustQuantity(c.id, delta));
    return true;
  } catch (e) {
    toast(errorMessage(e), { tone: 'warn' });
    return false;
  }
}

/** Opens the add dialog prefilled with this part (a new code is required). */
export function duplicatePart(c: Component): void {
  const { id: _id, created_at: _c, updated_at: _u, ...rest } = c;
  newPartDraft.value = { ...rest, part_code: '', quantity: 0, image_path: '' };
  editing.value = 'new';
}

export function findByCode(code: string): Component | undefined {
  const key = code.trim().toLocaleUpperCase('en');
  return components.value.find((c) => c.part_code.toLocaleUpperCase('en') === key);
}

/** An empty part with the owner's default quantity. */
export function blankInput(defaultQuantity: number): ComponentInput {
  return {
    id: null, part_code: '', category: '', subcategory: '', quantity: defaultQuantity, package: '', manufacturer: '', mpn: '', location: '',
    preferred_supplier: '', voltage_max: null, current_max: null, resistance: '', tolerance: '', power_rating: null, description: '',
    datasheet_url: '', unit_price: null, notes: '', image_path: '', attributes: {}, custom_fields: {},
  };
}

export function toInput(c: Component): ComponentInput {
  const { created_at: _c, updated_at: _u, ...rest } = c;
  return { ...rest };
}
