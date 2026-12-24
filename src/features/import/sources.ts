/**
 * Where an import comes from: a file the owner picked or dropped, or a deep link the extension
 * opened. Each becomes a Draft for the review screen; nothing is written here.
 */
import { decodeDeepLink, parseCinvPayload } from '@cinv/core';
import { computed, signal } from '@preact/signals';
import { api } from '../../api/commands';
import type { ImportMode, LibraryPart, RecognizedPage } from '../../api/types';
import { guessColumnMap, type ColumnMap } from '../../domain/importCore';
import { t } from '../../i18n';
import { customColumns } from '../../state/inventory';
import { errorMessage } from '../inventory/labels';
import { saveSettings, settings } from '../../state/settings';
import { dismissToast, toast, toasts } from '../../state/toasts';
import { view } from '../../state/ui';
import { watchUnsaved } from '../../state/unsaved';
import { draftFromCinv, draftFromTables, editRows, enrich, redraft, sourceTable, type Draft, type DraftRow, type Edit, type SourceTable } from './draft';
import { decodeText, MAX_FILE_BYTES, ownExport, tableFromCsv, tableFromJson, tablesFromXlsx } from './parsers';
import { PdfTimeout, readPdf } from './pdf';

/**
 * The draft on the review screen (one at a time), with everything the owner changed: it stays while
 * another page is open, and goes when it is written or cancelled.
 */
export const pendingDraft = signal<Draft | null>(null);
/** The lines of it that the owner changed. */
export const editedLines = (d: Draft): number => Object.keys(d.edits).length;
watchUnsaved(() => {
  const count = pendingDraft.value ? editedLines(pendingDraft.value) : 0;
  return count ? t('unsaved.review', { count }) : null;
});
/** The file that is being read. */
export const importBusy = signal<string | null>(null);
/** Files that could not be read. */
export const readErrors = signal<Array<{ name: string; error: unknown }>>([]);

export class ImportReadError extends Error {
  constructor(public readonly key: string, public readonly params: Record<string, string | number> = {}) {
    super(key);
  }
}

/** The library answers this many codes at a time. */
const LOOKUP_STEP = 10_000;

/** What the library knows about codes; null for one it does not have. */
async function lookUp(codes: string[]): Promise<Map<string, LibraryPart | null>> {
  const known = new Map<string, LibraryPart | null>();
  for (let i = 0; i < codes.length; i += LOOKUP_STEP) {
    const some = codes.slice(i, i + LOOKUP_STEP);
    const found = await api.lookupLibrary(some).catch(() => []);
    some.forEach((c, k) => known.set(c, found[k] ?? null));
  }
  return known;
}

function suggest(d: Draft, known: Map<string, LibraryPart | null>): Draft {
  const one = (r: DraftRow) => {
    const part = known.get(r.part_code);
    return part === undefined ? r : enrich([r], [part])[0]!;
  };
  return { ...d, rows: d.rows.map(one) };
}

const withLibrary = async (d: Draft) => suggest(d, await lookUp(d.rows.map((r) => r.part_code)));

/** Look-ups for the open review that are still under way. */
let lookups: Promise<unknown> = Promise.resolve();
/** An import waits for them, so it writes what the review will show. */
export const lookupsDone = (): Promise<unknown> => lookups;

/** Changes the open draft and looks codes up for it, unless it is closed by the time they are found. */
function change(next: Draft, codes: string[]): Promise<void> {
  pendingDraft.value = next;
  if (!codes.length) return Promise.resolve();
  const done = lookUp(codes).then((known) => {
    if (pendingDraft.value?.id === next.id) pendingDraft.value = suggest(pendingDraft.value, known);
  });
  lookups = Promise.all([lookups, done]);
  return done;
}

/** What the owner changes on lines. A corrected code is looked up again. */
export async function changeLines(keys: string[], edit: Edit): Promise<void> {
  const d = pendingDraft.value;
  if (d) await change(editRows(d, new Set(keys), edit), edit.part_code ? [edit.part_code] : []);
}

export function setMode(mode: ImportMode): void {
  if (pendingDraft.value) pendingDraft.value = { ...pendingDraft.value, mode };
}

/** Reads the open draft again, with other fields for its columns or other sheets. */
async function readAgain(tables: SourceTable[], map: ColumnMap): Promise<void> {
  const next = redraft(pendingDraft.value!, tables, map);
  await change(next, next.rows.map((r) => r.part_code));
}

export async function remap(map: ColumnMap): Promise<void> {
  const table = pendingDraft.value?.table;
  if (table) await readAgain(table.tables, map);
}

export async function switchSheet(at: number, on: boolean): Promise<void> {
  const table = pendingDraft.value?.table;
  if (!table) return;
  const tables = table.tables.map((s, i) => (i === at ? { ...s, on } : s));
  const error = tooLong(tables);
  if (error) toast(t(error.key, error.params), { tone: 'warn' });
  else await readAgain(tables, table.map);
}

export function closeReview(): void {
  pendingDraft.value = null;
}

/** The most lines the database takes in one import. */
const MAX_LINES = 100_000;

function tooLong(tables: SourceTable[]): ImportReadError | null {
  const lines = tables.reduce((n, s) => n + (s.on ? s.rows.length : 0), 0);
  return lines > MAX_LINES ? new ImportReadError('import.errors.tooManyLines', { lines, max: MAX_LINES }) : null;
}

/** A draft of tables: the columns by their names, on every sheet, also on one that is switched off. */
function fromTables(source: Parameters<typeof draftFromTables>[0], tables: SourceTable[]): Promise<Draft> {
  const error = tooLong(tables);
  if (error) throw error;
  return withLibrary(draftFromTables(source, tables, guessColumnMap(tables.flatMap((s) => s.rows), customColumns.value)));
}

/** The text of a scanned page. A system without text recognition finds none, like a page without text. */
async function recognize(png: Uint8Array): Promise<RecognizedPage> {
  return api.recognizeText(png).catch((e: { code?: string }) => {
    if (e.code === 'unsupported') throw new ImportReadError('import.errors.pdfNoText');
    throw e;
  });
}

/** Reads a file into a draft. Throws ImportReadError with a message key the UI translates. */
export async function readFile(name: string, bytes: Uint8Array, stop?: AbortSignal): Promise<Draft> {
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
    const { rows, hasText, scanned, pictures, shop, skipped, unsure } = await readPdf(bytes, recognize, stop).catch((e: unknown) => {
      throw e instanceof PdfTimeout ? new ImportReadError('import.errors.pdfTimeout', { seconds: e.seconds }) : e;
    });
    if (!hasText) throw new ImportReadError('import.errors.pdfNoText');
    if (!rows.length) throw new ImportReadError('import.errors.pdfNoRows');
    const table = sourceTable({ rows, skipped });
    for (const at of unsure) table.remarks.set(at, { code: 'unsure' });
    return fromTables({ label: name, kind: 'pdf', site: shop ?? undefined, scanned, pictures }, [table]);
  }
  throw new ImportReadError('import.errors.unknownType', { ext: ext || '?' });
}

/**
 * Lists that wait for the review screen: files, and links from the extension. One that arrives while
 * a review is open waits its turn instead of replacing it (the owner may be editing counts there).
 */
const waiting = signal<Array<{ file: File } | { url: string }>>([]);
export const waitingCount = computed(() => waiting.value.length);
/** The link opened last, while its review is open: one send can reach the app more than once. */
let lastOpened: { url: string; at: number } | null = null;
const REPEAT_MS = 3_000;

/** Files the owner picked or dropped. */
export async function openFiles(files: File[]): Promise<void> {
  readErrors.value = [];
  waiting.value = [...waiting.value, ...files.map((file) => ({ file }))];
  await openNext();
}

/** Deep links the shell queued (from the extension). */
export async function openDeepLinks(): Promise<void> {
  const taken = await api.takeDeepLinks().catch(() => [] as string[]);
  if (!taken.length) return;
  if (settings.value?.browser_links === false) {
    offerLinks(taken);
    return;
  }
  await queueLinks(taken);
}

/** Lists that arrived while they are switched off, and the one notice that offers them. */
let held: string[] = [];
let heldNotice = 0;

function offerLinks(taken: string[]): void {
  // A closed notice is a no to its lists.
  if (!toasts.value.some((x) => x.id === heldNotice)) held = [];
  held = [...new Set([...held, ...taken])];
  dismissToast(heldNotice);
  heldNotice = toast(t('import.linksOff'), {
    tone: 'warn',
    actionLabel: t('import.linksTurnOn'),
    onAction: async () => {
      const links = held;
      held = [];
      try {
        await saveSettings({ browser_links: true });
      } catch (e) {
        toast(errorMessage(e), { tone: 'warn' });
        offerLinks(links);
        return;
      }
      await queueLinks(links);
    },
  });
}

async function queueLinks(taken: string[]): Promise<void> {
  let queued = false;
  for (const url of new Set(taken)) {
    if (waiting.value.some((w) => 'url' in w && w.url === url)) continue;
    if (lastOpened?.url === url) {
      if (Date.now() - lastOpened.at < REPEAT_MS) continue;
      if (pendingDraft.value) {
        view.value = 'import';
        toast(t('import.linkOpen'), { tone: 'info' });
        continue;
      }
    }
    waiting.value = [...waiting.value, { url }];
    queued = true;
  }
  if (queued && (pendingDraft.value || importBusy.value)) toast(t('import.linkQueued'), { tone: 'info' });
  await openNext();
}

let opening = false;

/** Opens what waits next, unless a review is open. */
async function openNext(): Promise<void> {
  if (opening) return;
  opening = true;
  try {
    while (waiting.value.length && !pendingDraft.value) {
      const [next, ...rest] = waiting.value;
      waiting.value = rest;
      if ('file' in next!) await openFile(next.file);
      else await openLink(next!.url);
    }
  } finally {
    opening = false;
  }
}

let reading = new AbortController();
/** Gives up the file that is being read; a scan of many pages takes minutes. */
export const stopReading = (): void => reading.abort();

async function openFile(file: File): Promise<void> {
  importBusy.value = file.name;
  const { signal } = reading = new AbortController();
  try {
    const draft = await readFile(file.name, new Uint8Array(await file.arrayBuffer()), signal);
    if (!signal.aborted) pendingDraft.value = draft;
  } catch (error) {
    if (!signal.aborted) readErrors.value = [...readErrors.value, { name: file.name, error }];
  } finally {
    importBusy.value = null;
  }
}

/**
 * Turns a link into a draft. Every failure is shown: a link that silently did nothing looked to the
 * owner as if the extension had not sent anything.
 */
async function openLink(url: string): Promise<void> {
  lastOpened = { url, at: Date.now() };
  try {
    const raw = await decodeDeepLink(url);
    const r = raw ? parseCinvPayload(raw) : null;
    if (!r?.ok) {
      toast(t('import.errors.link'), { tone: 'warn' });
      return;
    }
    pendingDraft.value = await withLibrary(draftFromCinv(r.payload, 'link', r.dropped));
    view.value = 'import';
    toast(t('import.linkReceived', { count: r.payload.items.length, shop: pendingDraft.value.label }), { tone: 'info' });
  } catch (e) {
    toast(t('import.errors.linkFailed', { error: e instanceof Error ? e.message : String(e) }), { tone: 'warn' });
  }
}

// When a review closes (imported or cancelled), the next list opens, and its own link may come again.
pendingDraft.subscribe((d) => {
  if (d) return;
  lastOpened = null;
  if (waiting.value.length) queueMicrotask(() => void openNext());
});
