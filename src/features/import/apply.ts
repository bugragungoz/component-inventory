/**
 * Writing a reviewed list, and undoing it. What happened is kept here and not on the page: a list that
 * was written is closed for good, whatever page is open, and its result stays until the owner closes it.
 */
import { batch, signal } from '@preact/signals';
import { api } from '../../api/commands';
import { AppError } from '../../api/invoke';
import type { ImportBatch, ImportMode, ImportResult, UndoResult } from '../../api/types';
import { formatList, t } from '../../i18n';
import { confirm } from '../../state/dialogs';
import { components, loadInventory } from '../../state/inventory';
import { toast } from '../../state/toasts';
import { errorMessage } from '../inventory/labels';
import { isReady, pieces, totals, type Draft } from './draft';
import { importRows, planImport, type Plan } from './plan';
import { closeReview, lookupsDone, pendingDraft } from './sources';

export interface FinishedImport {
  label: string;
  mode: ImportMode;
  result: ImportResult;
  /** Parts that were not there before, parts that were, and parts that are gone. */
  created: number;
  updated: number;
  removed: number;
  /** The pieces of the list, as the review said. */
  pieces: number;
  /** What undoing it did, once it is undone. */
  undone: UndoResult | null;
}

/** The import written last, until the owner closes its result. */
export const lastImport = signal<FinishedImport | null>(null);
/** An import from the history that was undone, until the owner closes what it says. */
export const lastUndo = signal<{ label: string; result: UndoResult } | null>(null);
/** How many lines are being written; 0 when nothing is. */
export const applying = signal(0);

/** Codes named in a question before the rest is only counted. */
const NAMED = 5;
export function someCodes(codes: string[], named = NAMED): string {
  if (codes.length <= named) return formatList(codes);
  return t('import.codesAndMore', { count: codes.length - named, codes: codes.slice(0, named).join(', ') });
}

function replaceQuestion({ removed }: Plan): string {
  if (!removed.length) return t('import.replaceKeepsAll');
  return t('import.replaceBody', { count: removed.length, codes: someCodes(removed.map((r) => r.part_code)) });
}

/** The words for a failed import; a line that the database refused is named by its place and its code. */
function failure(e: unknown, d: Draft, plan: Plan): string {
  if (!(e instanceof AppError) || e.row === null) return errorMessage(e);
  const row = d.rows.filter((r) => plan.lines.has(r.key))[e.row];
  return row ? t('import.errors.refused', { n: d.rows.indexOf(row) + 1, code: row.part_code.slice(0, 40) }) : errorMessage(e);
}

/** "Replace everything" writes each part anew, so there the core counts them all as created. */
function finished(d: Draft, plan: Plan, result: ImportResult): FinishedImport {
  const all = result.created + result.updated + result.unchanged;
  const fresh = d.mode === 'replace' ? plan.fresh : result.created;
  return {
    label: d.label, mode: d.mode, result, created: fresh, updated: d.mode === 'replace' ? all - fresh : result.updated, removed: plan.removed.length,
    pieces: totals(d.rows, plan).pieces, undone: null,
  };
}

let writing = false;

/** Writes the open review, once. */
export async function applyDraft(): Promise<void> {
  if (writing) return;
  writing = true;
  let written = false;
  try {
    await lookupsDone();
    written = await write();
  } finally {
    writing = false;
  }
  if (written) await reload();
}

const reload = () => loadInventory().catch((e: unknown) => { toast(errorMessage(e), { tone: 'warn' }); });

async function write(): Promise<boolean> {
  const d = pendingDraft.value;
  if (!d) return false;
  const plan = planImport(d.rows, d.mode, components.value);
  const rows = importRows(d, components.value, plan);
  if (!rows.length) return false;
  if (d.mode === 'replace' && !(await confirm({
    title: t('import.replaceTitle'), body: replaceQuestion(plan), confirmLabel: t('import.replaceConfirm'), cancelLabel: t('common.cancel'), danger: true,
  }))) return false;
  applying.value = rows.length;
  try {
    const result = await api.applyImport({ source_label: d.label, source_kind: d.kind, mode: d.mode, rows });
    batch(() => {
      lastImport.value = finished(d, plan, result);
      lastUndo.value = null;
      applying.value = 0;
      closeReview();
    });
    return true;
  } catch (e) {
    applying.value = 0;
    toast(failure(e, d, plan), { tone: 'warn' });
    return false;
  }
}

/** Undoes an import. Throws when the core does not do it. */
export async function undoImport(id: number, label: string): Promise<void> {
  const result = await api.undoImport(id);
  const last = lastImport.value;
  if (last?.result.batch_id === id) lastImport.value = { ...last, undone: result };
  else lastUndo.value = { label, result };
  await reload();
}

/** This many of the latest imports are compared, and so many of the lines have to be the same. */
const EARLIER_IMPORTS = 20;
const SAME_SHARE = 0.8;

export interface EarlierImport {
  batch: ImportBatch;
  /** Codes with the same count, of all codes of the list. */
  same: number;
  of: number;
}

/** The latest import that brought the same codes with the same counts, whatever it was called. */
export async function findEarlier(d: Draft): Promise<EarlierImport | null> {
  const counts = new Map<string, number>();
  for (const r of d.rows) {
    const code = r.part_code.trim().toUpperCase();
    if (isReady(r)) counts.set(code, (counts.get(code) ?? 0) + pieces(r)!);
  }
  const of = counts.size;
  const alike = (n: number) => n >= of * SAME_SHARE && of >= n * SAME_SHARE;
  const batches = of ? (await api.listImports()).filter((b) => b.status === 'applied' && alike(b.row_count)).slice(0, EARLIER_IMPORTS) : [];
  for (const b of batches) {
    const { items } = await api.getImport(b.id);
    const same = items.filter((i) => i.action !== 'removed' && counts.get(i.part_code.toUpperCase()) === (b.mode === 'add' ? i.qty_after - i.qty_before : i.qty_after)).length;
    if (same >= of * SAME_SHARE) return { batch: b, same, of };
  }
  return null;
}
