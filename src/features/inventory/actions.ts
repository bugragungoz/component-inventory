/**
 * Part actions shared by the table, the detail panel and the selection bar. Every destructive
 * action asks in the app first (`confirm` resolves only when the owner answers) and offers Undo.
 */
import { api } from '../../api/commands';
import { toAppError } from '../../api/invoke';
import type { Component, ComponentInput, CountResult } from '../../api/types';
import { t } from '../../i18n';
import { confirm } from '../../state/dialogs';
import { components, loadInventory, refreshUsage, removeLocal, selectedElsewhere, upsertLocal, usage } from '../../state/inventory';
import { toast } from '../../state/toasts';
import { detailId, editing, newPartDraft, view } from '../../state/ui';
import { codesOf, errorMessage } from './labels';

/** Asks, deletes, and offers Undo (the same ids and BOM lines come back). */
export async function askDelete(list: Component[]): Promise<boolean> {
  if (!list.length) return false;
  const used = list.filter((c) => usage.value.has(c.id)).length;
  // Several parts always come from the selection.
  const hidden = list.length > 1 ? selectedElsewhere.value : [];
  const body = [
    list.length === 1 ? t('delete.bodyOne', { code: list[0]!.part_code }) : t('delete.bodyMany', { codes: codesOf(list, 5) }),
    hidden.length ? t('selection.hiddenCodes', { count: hidden.length, codes: codesOf(hidden, 5) }) : '',
    used ? t('delete.bodyUsed', { count: used }) : '',
    t('delete.bodyUndo'),
  ].filter(Boolean).join(' ');
  const ok = await confirm({
    title: t('delete.title', { count: list.length }),
    body,
    confirmLabel: t('delete.confirm'),
    cancelLabel: t('common.cancel'),
    danger: true,
  });
  if (!ok) return false;
  try {
    const snapshot = await api.deleteComponents(list.map((c) => c.id));
    removeLocal(list.map((c) => c.id));
    if (detailId.value !== null && list.some((c) => c.id === detailId.value)) detailId.value = null;
    if (snapshot.bom_rows.length) void refreshUsage().catch(() => {});
    toast(t('delete.done', { count: list.length, codes: codesOf(list) }), {
      tone: 'ok',
      actionLabel: t('common.undo'),
      onAction: async () => {
        try {
          const report = await api.restoreComponents(snapshot);
          await loadInventory();
          toast(report.skipped.length ? t('delete.restoredSkipped', { count: report.skipped.length }) : t('delete.restored', { count: list.length, codes: codesOf(list) }),
            { tone: report.skipped.length ? 'warn' : 'ok' });
        } catch (e) {
          toast(errorMessage(e), { tone: 'warn' });
        }
      },
    });
    return true;
  } catch (e) {
    toast(errorMessage(e), { tone: 'warn' });
    return false;
  }
}

/**
 * Says what a bulk change did and offers Undo, which goes back to the backup made right before it.
 * The core refuses once something else was written since; the owner is then sent to the backups.
 * `undone` puts back what the screen changed along with it.
 */
export function bulkDone(message: string, done: CountResult, undone?: () => void): void {
  toast(message, {
    tone: 'ok',
    duration: 12000,
    actionLabel: t('common.undo'),
    onAction: async () => {
      try {
        await api.undoBulk(done);
        await loadInventory();
        undone?.();
        toast(t('undo.done'), { tone: 'ok' });
      } catch (e) {
        if (toAppError(e).code !== 'conflict') toast(errorMessage(e), { tone: 'warn' });
        else toast(t('undo.changedSince'), { tone: 'warn', actionLabel: t('nav.backups'), onAction: () => { view.value = 'backups'; } });
      }
    },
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
