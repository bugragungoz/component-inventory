/**
 * Where an import comes from: a file the owner picked or dropped, or a deep link the extension
 * opened. Each becomes a Draft for the review screen; nothing is written here.
 */
import { decodeDeepLink, parseCinvPayload } from '@cinv/core';
import { signal } from '@preact/signals';
import { api } from '../../api/commands';
import type { LibraryPart } from '../../api/types';
import { guessColumnMap, type ColumnMap } from '../../domain/importCore';
import { t } from '../../i18n';
import { customColumns } from '../../state/inventory';
import { toast } from '../../state/toasts';
import { view } from '../../state/ui';
import { draftFromCinv, draftFromTables, editRows, enrich, redraft, sourceTable, type Draft, type Edit, type SourceTable } from './draft';
import { decodeText, MAX_FILE_BYTES, ownExport, tableFromCsv, tableFromJson, tablesFromXlsx } from './parsers';
import { PdfTimeout, readPdf } from './pdf';

/** The draft waiting on the review screen (one at a time). */
export const pendingDraft = signal<Draft | null>(null);
export const importBusy = signal<string | null>(null);

export class ImportReadError extends Error {
  constructor(public readonly key: string, public readonly params: Record<string, string | number> = {}) {
    super(key);
  }
}

/** The library answers this many codes at a time. */
const LOOKUP_STEP = 10_000;

async function withLibrary(d: Draft): Promise<Draft> {
  const codes = d.rows.map((r) => r.part_code);
  const lib: Array<LibraryPart | null> = [];
  for (let i = 0; i < codes.length; i += LOOKUP_STEP) {
    const some = codes.slice(i, i + LOOKUP_STEP);
    lib.push(...(await api.lookupLibrary(some).catch(() => some.map(() => null))));
  }
  return { ...d, rows: enrich(d.rows, lib) };
}

/** Changes the open draft, unless it was closed or replaced in the meantime. */
function changeDraft(id: number, change: (d: Draft) => Draft): void {
  if (pendingDraft.value?.id === id) pendingDraft.value = change(pendingDraft.value);
}

/** What the owner changes on lines. A corrected code is looked up again. */
export async function changeLines(keys: string[], change: Edit): Promise<void> {
  const d = pendingDraft.value;
  if (!d) return;
  pendingDraft.value = editRows(d, new Set(keys), change);
  const code = change.part_code;
  if (!code) return;
  const lib = await api.lookupLibrary([code]).catch(() => [null]);
  changeDraft(d.id, (now) => ({ ...now, rows: now.rows.map((r) => (keys.includes(r.key) && r.part_code === code ? enrich([r], lib)[0]! : r)) }));
}

/** The draft after the owner chose other fields for the columns. */
export function remap(d: Draft, map: ColumnMap): Promise<Draft> {
  return withLibrary(redraft(d, d.table?.tables ?? [], map));
}

/** The draft after the owner switched a sheet on or off. */
export function switchSheet(d: Draft, at: number, on: boolean): Promise<Draft> {
  return withLibrary(redraft(d, (d.table?.tables ?? []).map((s, i) => (i === at ? { ...s, on } : s)), d.table?.map ?? {}));
}

/** The most lines the database takes in one import. */
const MAX_LINES = 100_000;

/** A draft of tables: the columns by their names, on every sheet, also on one that is switched off. */
function fromTables(source: Parameters<typeof draftFromTables>[0], tables: SourceTable[]): Promise<Draft> {
  const lines = tables.reduce((n, s) => n + (s.on ? s.rows.length : 0), 0);
  if (lines > MAX_LINES) throw new ImportReadError('import.errors.tooManyLines', { lines, max: MAX_LINES });
  return withLibrary(draftFromTables(source, tables, guessColumnMap(tables.flatMap((s) => s.rows), customColumns.value)));
}

/** Reads a file into a draft. Throws ImportReadError with a message key the UI translates. */
export async function readFile(name: string, bytes: Uint8Array): Promise<Draft> {
  if (bytes.length > MAX_FILE_BYTES) throw new ImportReadError('import.errors.tooLarge', { mb: 30 });
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (name.toLowerCase().endsWith('.cinv.json') || ext === 'json') {
    const text = decodeText(bytes);
    const r = parseCinvPayload(text);
    if (r.ok) return withLibrary(draftFromCinv(r.payload, 'cinv', r.dropped));
    // Not from the extension: a plain list of parts (this app's own JSON export, the Drive copy, the
    // old app's export) is read like a spreadsheet, with the column mapping on the review screen.
    if (r.error === 'not-cinv') {
      const table = tableFromJson(text);
      if (table && !table.rows.length) throw new ImportReadError('import.errors.empty');
      if (table && Object.values(guessColumnMap(table.rows)).some((f) => f === 'part_code' || f === 'description')) {
        return fromTables({ label: name, kind: 'json' }, [table]);
      }
    }
    throw new ImportReadError(`import.errors.cinv.${r.error}`);
  }
  if (ext === 'csv' || ext === 'txt' || ext === 'tsv') {
    const table = tableFromCsv(bytes);
    if (!table.rows.length) throw new ImportReadError('import.errors.empty');
    return fromTables({ label: name, kind: 'csv' }, [table]);
  }
  if (ext === 'xlsx' || ext === 'xls' || ext === 'ods') {
    const sheets = await tablesFromXlsx(bytes);
    if (!sheets.length) throw new ImportReadError('import.errors.empty');
    const own = ownExport(sheets);
    return fromTables({ label: name, kind: 'xlsx', repeats: own?.repeats ?? [] }, own?.tables ?? sheets);
  }
  if (ext === 'pdf') {
    const { rows, hasText, shop, skipped, unsure } = await readPdf(bytes).catch((e: unknown) => {
      throw e instanceof PdfTimeout ? new ImportReadError('import.errors.pdfTimeout', { seconds: e.seconds }) : e;
    });
    if (!hasText) throw new ImportReadError('import.errors.pdfNoText');
    if (!rows.length) throw new ImportReadError('import.errors.pdfNoRows');
    const table = sourceTable({ rows, skipped });
    for (const at of unsure) table.remarks.set(at, { code: 'unsure' });
    return fromTables({ label: name, kind: 'pdf', site: shop ?? undefined }, [table]);
  }
  throw new ImportReadError('import.errors.unknownType', { ext: ext || '?' });
}

/**
 * Links from the extension that wait for the review screen. A link that arrives while another
 * review is open waits its turn instead of replacing it (the owner may be editing counts there).
 */
const waitingLinks: string[] = [];
/** The last link opened, so a repeat delivery of the same send is not reviewed twice. */
let lastOpened: { url: string; at: number } | null = null;
const REPEAT_MS = 15_000;

/** Deep links the shell queued (from the extension). Opens the review screen for the next one. */
export async function openDeepLinks(): Promise<void> {
  const taken = await api.takeDeepLinks().catch(() => [] as string[]);
  const now = Date.now();
  const fresh = taken.filter((u, i) => taken.indexOf(u) === i && !waitingLinks.includes(u)
    && !(lastOpened && lastOpened.url === u && now - lastOpened.at < REPEAT_MS));
  waitingLinks.push(...fresh);
  if (pendingDraft.value) {
    if (fresh.length) toast(t('import.linkQueued'), { tone: 'info' });
    return;
  }
  await openNextLink();
}

/**
 * Turns the next waiting link into a draft. Every failure is shown: a link that silently did
 * nothing looked to the owner as if the extension had not sent anything.
 */
async function openNextLink(): Promise<void> {
  while (waitingLinks.length && !pendingDraft.value) {
    const url = waitingLinks.shift()!;
    lastOpened = { url, at: Date.now() };
    try {
      const raw = await decodeDeepLink(url);
      const r = raw ? parseCinvPayload(raw) : null;
      if (!r?.ok) {
        toast(t('import.errors.link'), { tone: 'warn' });
        continue;
      }
      pendingDraft.value = await withLibrary(draftFromCinv(r.payload, 'link', r.dropped));
      view.value = 'import';
      toast(t('import.linkReceived', { count: r.payload.items.length, shop: pendingDraft.value.label }), { tone: 'info' });
    } catch (e) {
      toast(t('import.errors.linkFailed', { error: e instanceof Error ? e.message : String(e) }), { tone: 'warn' });
    }
  }
}

// When a review closes (imported or cancelled), the next waiting link opens.
pendingDraft.subscribe((d) => {
  if (!d && waitingLinks.length) queueMicrotask(() => void openNextLink());
});
