/**
 * The review draft: every line the owner sees before anything is written. Pure (no DOM, no Tauri),
 * so the rules are unit-tested. A line carries the count it read, the pack size, *why* the piece
 * count is what it is, and anything that needs a look.
 */
import { packFromName, shopLabel, SHOPS, type CleanPayload } from '@cinv/core';
import type { ImportMode, Json, LibraryPart } from '../../api/types';
import { heuristicClassify } from '../../domain/bulk';
import { lookupCanonical, lookupComponent } from '../../domain/classify/datasheetDb';
import { categorizeByDescription } from '../../domain/classify/words';
import { applyColumnMap, columnsOf, countColumns, isOwnColumn, lineText, ownKey, type ColumnMap, type ImportField, type RawNumbers, type RawRow } from '../../domain/importCore';
import { extractMpnFromText, resolvePartCode } from '../../domain/importFixup';
import { parseLocaleNumber, parseQuantity } from '../../domain/number';
import { kindFromLink } from '../../domain/shopLink';
import { fold } from '../../domain/search';
import { normalizeCategory } from '../../domain/taxonomy';
import { storedCategory, storedSubcategory } from '../inventory/labels';

export type SourceKind = 'csv' | 'xlsx' | 'json' | 'pdf' | 'cinv' | 'link';

/** Why a number is what it is, or what needs a look. Shown translated (import.reason.<code>). */
export type Reason =
  | { code: 'read-from'; column: string }
  | { code: 'count-edited' }
  | { code: 'pack-rule'; size: number }
  | { code: 'pack-extension'; size: number }
  | { code: 'pack-edited'; size: number }
  | { code: 'per-piece' }
  | { code: 'note'; text: string };

export type Issue =
  /** The list has no count column. */
  | { code: 'assumed-count' }
  /** It has one, and this line has nothing in it. */
  | { code: 'empty-count' }
  | { code: 'no-quantity'; raw: string }
  | { code: 'not-whole'; raw: string }
  | { code: 'no-code' }
  | { code: 'name-as-code' }
  | { code: 'code-from-name' }
  | { code: 'code-from-field'; field: 'mpn' | 'notes' }
  | { code: 'shop-code'; code_: string }
  /** A price or a limit that is no number. */
  | { code: 'no-number'; field: ImportField; raw: string }
  | { code: 'filled-library'; source: string }
  | { code: 'duplicate'; count: number }
  | { code: 'on-sheets'; sheets: string[] }
  /** The app's own export has the part on a second sheet, with another count. */
  | { code: 'other-count'; sheet: string; count: string }
  /** The reader is not sure of the line (a PDF whose columns run into each other). */
  | { code: 'unsure' }
  /** The list has the line as cancelled, sent back or refunded. */
  | { code: 'given-back'; status: string };

/** What the owner changed on a line. Kept apart from the line, so another column mapping keeps it. */
export interface Edit {
  include?: boolean;
  units?: number;
  pack?: number;
  part_code?: string;
}

export interface DraftRow {
  /** The place of the line in its source ("sheet.row"), the same after another mapping. */
  key: string;
  /** The sheet it is on, for a workbook. */
  sheet: string;
  include: boolean;
  part_code: string;
  /** What the source called it (product name, description). */
  name: string;
  units: number | null;
  pack: number;
  category: string;
  subcategory: string;
  package: string;
  manufacturer: string;
  mpn: string;
  location: string;
  preferred_supplier: string;
  description: string;
  datasheet_url: string;
  notes: string;
  resistance: string;
  tolerance: string;
  unit_price: number | null;
  voltage_max: number | null;
  current_max: number | null;
  power_rating: number | null;
  /** Values for the owner's own columns, by column key. */
  custom_fields: Json;
  attributes: Json;
  /** Fields that the source does not say: they came from the library, the rules or the shop's name. */
  suggested: string[];
  url: string;
  why: Reason[];
  issues: Issue[];
}

/** One table of a source: the only one of a file, or a sheet of a workbook. */
export interface SourceTable {
  /** The sheet's name; empty when the file has no sheets. */
  name: string;
  /** Read into the review. */
  on: boolean;
  /** Hidden in the workbook: the owner does not see it there, so it starts switched off. */
  hidden: boolean;
  rows: RawRow[];
  /** The numbers among the cells, row by row. */
  numbers: RawNumbers[];
  /** Parameters that a JSON file has beside its columns, row by row; empty when the file has none. */
  attributes: Json[];
  /** What the reader saw on a line, by row. */
  remarks: Map<number, Issue>;
  /** Titles and totals, as text. */
  skipped: string[];
}

export interface Draft {
  id: number;
  label: string;
  kind: SourceKind;
  rows: DraftRow[];
  mode: ImportMode;
  edits: Record<string, Edit>;
  /** Table sources keep what they read, so the owner can change the mapping and the sheets. */
  table?: {
    tables: SourceTable[];
    map: ColumnMap;
    columns: string[];
    /** Columns that could be the count, the best one first. */
    counts: string[];
    /** Columns with something in them that feed no field. */
    unread: string[];
    /** Sheets of the app's own export that repeat the parts of the first. */
    repeats: string[];
  } | undefined;
  /** Lines of the source that gave no part, as text (titles, totals, lines that could not be read): reported, never guessed. */
  skipped: string[];
  /** More such lines, which the extension only counted. */
  skippedCount?: number;
  /** The text was recognized from a picture: lines may be missing and characters mixed up. */
  scanned?: boolean;
  /** Pages of a PDF that are pictures: those between pages with text whose text was recognized, and those where none was. */
  pictures?: { read: number[]; unread: number[] };
  site?: string | undefined;
}

let seq = 0;

function blankRow(key: string): DraftRow {
  return {
    key, sheet: '', include: true, part_code: '', name: '', units: null, pack: 1, category: '', subcategory: '', package: '', manufacturer: '',
    mpn: '', location: '', preferred_supplier: '', description: '', datasheet_url: '', notes: '', resistance: '', tolerance: '', unit_price: null,
    voltage_max: null, current_max: null, power_rating: null, custom_fields: {}, attributes: {}, suggested: [], url: '', why: [], issues: [],
  };
}

/** A part without a part number (a screwdriver, a module) is stored under its name. */
export function nameAsCode(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, 128);
}

/** Pieces this line adds: units x pack, or null when the count could not be read. */
export function pieces(r: DraftRow): number | null {
  return r.units === null ? null : r.units * r.pack;
}

const LOOK = new Set<Issue['code']>(['assumed-count', 'empty-count', 'no-quantity', 'not-whole', 'no-code', 'name-as-code', 'code-from-name', 'shop-code', 'on-sheets', 'other-count', 'unsure', 'given-back']);

/** The limits of the database (imports.rs). One line over them would stop the whole import. */
export const MAX_CODE = 128;
export const MAX_PIECES = 999_999;

export function isTooLong(r: DraftRow): boolean {
  return [...r.part_code.trim()].length > MAX_CODE;
}

export function isTooMany(r: DraftRow): boolean {
  return (pieces(r) ?? 0) > MAX_PIECES;
}

/** The list has no count for the line; one piece is assumed. */
export function isAssumed(r: DraftRow): boolean {
  return r.issues.some((i) => i.code === 'assumed-count');
}

/** A line that can be written: ticked, with a code and a count that the database takes. */
export function isReady(r: DraftRow): boolean {
  return r.include && r.units !== null && r.part_code.trim() !== '' && !isTooLong(r) && !isTooMany(r);
}

export function needsLook(r: DraftRow): boolean {
  return isTooLong(r) || isTooMany(r) || r.issues.some((i) => LOOK.has(i.code) || (i.code === 'code-from-field' && i.field !== 'mpn'));
}

export function sourceTable(t: { rows: RawRow[]; numbers?: RawNumbers[]; skipped?: string[] } | RawRow[], name = '', hidden = false): SourceTable {
  const { rows, numbers = [], skipped = [] } = Array.isArray(t) ? { rows: t } : t;
  return { name, on: !hidden, hidden, rows, numbers, attributes: [], remarks: new Map(), skipped };
}

/** A price or a limit, perhaps with its currency or unit ("₺12,50", "35 V"). */
function amount(text: string): number | null {
  return parseLocaleNumber(text) ?? parseLocaleNumber(text.replace(/^[₺$€£]\s*|\s*(?:₺|TL|TRY|USD|EUR|\$|€|£|V|A|W)$/gi, ''));
}

/** Columns that only this app or a database writes; nobody misses them. */
const BOOKKEEPING = new Set(['id', 'created_at', 'updated_at', 'created at', 'updated at', 'image_path']);

/** A cell that says nothing but that the line was cancelled or sent back, folded. */
const GIVEN_BACK = /^(?:(?:(?:siparis |urun )?(?:iptal|iade)(?: edildi| edilmis)?)|cancell?ed|refunded|returned|storniert|erstattet|retourniert|zuruckgegeben|отмен[её]н[оа]?|возвращ[её]н[оа]?|возврат|已取消|已退款|已退货|ملغى|ملغي|مسترد)$/;
const isGivenBack = (cell: string) => cell.length > 2 && cell.length < 24 && !/\d/.test(cell) && GIVEN_BACK.test(fold(cell));

/** The lines of the tables that are on, through the column map. */
function readTables(d: Draft, tables: SourceTable[], map: ColumnMap, repeats: string[]): Draft {
  const rows: DraftRow[] = [];
  const skipped: string[] = [];
  tables.forEach((t, at) => {
    if (!t.on) return;
    skipped.push(...t.skipped);
    for (const { index, values: m, numbers: n, from } of applyColumnMap(t.rows, map, t.numbers)) {
      if (!m.part_code && !m.mpn && !m.description && !m.notes && !m.quantity) {
        skipped.push(lineText(Object.values(t.rows[index]!)));
        continue;
      }
      if (d.kind === 'pdf') {
        // A printed table loses what it cannot place: no cell under "Adet" is a count that was not found, not a list without counts.
        const count = Object.keys(map).find((c) => map[c] === 'quantity');
        if (count && !from.quantity) from.quantity = count;
        // Code and name ran into one column; the code is looked for in the text and the line is marked.
        if (/\s/.test(m.part_code ?? '') && !m.description) {
          m.description = m.part_code!;
          m.part_code = '';
        }
      }
      const r = blankRow(`${at}.${index}`);
      r.sheet = t.name;
      r.name = m.description ?? '';
      r.description = r.name;
      r.category = m.category ? storedCategory(m.category) : '';
      r.subcategory = m.subcategory ? storedSubcategory(m.subcategory, r.category) : '';
      r.package = m.package ?? '';
      r.manufacturer = m.manufacturer ?? '';
      r.mpn = m.mpn ?? '';
      r.location = m.location ?? '';
      r.preferred_supplier = m.preferred_supplier ?? '';
      r.datasheet_url = /^https?:\/\//i.test(m.datasheet_url ?? '') ? m.datasheet_url! : '';
      r.notes = m.notes ?? '';
      r.resistance = m.resistance ?? '';
      r.tolerance = m.tolerance ?? '';
      r.attributes = t.attributes[index] ?? {};
      for (const [f, v] of Object.entries(m)) if (v && isOwnColumn(f)) r.custom_fields[ownKey(f)] = v;
      for (const f of ['unit_price', 'voltage_max', 'current_max', 'power_rating'] as const) {
        r[f] = n[f] ?? (m[f] ? amount(m[f]) : null);
        if (m[f] && r[f] === null) r.issues.push({ code: 'no-number', field: f, raw: m[f] });
      }
      const rawQty = m.quantity ?? '';
      const q = n.quantity ?? parseQuantity(rawQty);
      if (!from.quantity) {
        r.units = 1;
        r.why.push({ code: 'per-piece' });
        r.issues.push({ code: 'assumed-count' });
      } else if (!rawQty) {
        r.issues.push({ code: 'empty-count' });
      } else if (q === null || q < 0) {
        r.issues.push({ code: 'no-quantity', raw: rawQty });
      } else {
        r.units = Math.round(q);
        r.why.push({ code: 'read-from', column: from.quantity });
        if (r.units !== q) r.issues.push({ code: 'not-whole', raw: rawQty });
      }
      const rule = d.site ? packFromName(d.site, r.name) : null;
      if (rule) {
        r.pack = rule.size;
        r.why.push({ code: 'pack-rule', size: rule.size });
      }
      if (d.site && !r.preferred_supplier) {
        r.preferred_supplier = shopLabel(d.site);
        r.suggested.push('preferred_supplier');
      }
      const code = resolvePartCode(m);
      if (code) {
        r.part_code = code.code;
        if (code.from === 'description') r.issues.push({ code: 'code-from-name' });
        else if (code.from !== 'part_code') r.issues.push({ code: 'code-from-field', field: code.from });
      } else if (r.name) {
        // Without the pack wording, so the next order of another pack size finds the same part.
        r.part_code = nameAsCode(rule?.base || r.name);
        r.issues.push({ code: 'name-as-code' });
      } else r.issues.push({ code: 'no-code' });
      const status = Object.values(t.rows[index]!).find((c) => isGivenBack(c.trim()));
      if (status) r.issues.push({ code: 'given-back', status: status.trim() });
      const remark = t.remarks.get(index);
      if (remark) r.issues.push(remark);
      const edit = d.edits[r.key];
      rows.push(edit ? edited(r, edit) : r);
    }
  });
  const raw = tables.flatMap((t) => (t.on ? t.rows : []));
  const columns = columnsOf(raw);
  const counts = countColumns(raw, columns);
  const unread = columns.filter((c) => !map[c] && !counts.includes(c) && !BOOKKEEPING.has(c.toLowerCase()) && raw.some((r) => r[c]));
  return { ...d, rows: markDuplicates(rows), skipped, table: { tables, map, columns, counts, unread, repeats } };
}

/** The draft of a file with one table or several sheets. */
export function draftFromTables(source: { label: string; kind: SourceKind; site?: string | undefined; scanned?: boolean; pictures?: { read: number[]; unread: number[] }; repeats?: string[] }, tables: SourceTable[], map: ColumnMap): Draft {
  const { repeats = [], ...rest } = source;
  return readTables({ id: ++seq, ...rest, rows: [], mode: 'add', edits: {}, skipped: [] }, tables, map, repeats);
}

/** Rows from one table (CSV, a PDF table) through the column map. */
export function draftFromTable(raw: RawRow[], map: ColumnMap, kind: SourceKind, label: string, site?: string): Draft {
  return draftFromTables({ label, kind, site }, [sourceTable(raw)], map);
}

/** The same draft read again with another mapping or other sheets. The shop and what the owner changed stay. */
export function redraft(d: Draft, tables: SourceTable[], map: ColumnMap): Draft {
  return d.table ? readTables(d, tables, map, d.table.repeats) : d;
}

/** Rows from the extension (a .cinv.json file or a deep link). */
export function draftFromCinv(p: CleanPayload, kind: 'cinv' | 'link', dropped: number): Draft {
  const shop = SHOPS.find((s) => s.id === p.source.site) ?? null;
  const rows = p.items.map((item, i) => {
    const r = blankRow(`0.${i}`);
    r.name = item.name;
    r.description = item.name;
    r.url = item.url;
    r.units = item.qty;
    r.preferred_supplier = shop ? shop.label : p.source.site ? shopLabel(p.source.site) : '';
    r.suggested.push('preferred_supplier');
    r.category = item.category ? storedCategory(item.category) : '';
    const shopCode = () => {
      r.notes = `${r.preferred_supplier}: ${item.code}`;
      r.suggested.push('notes');
    };
    const fromName = extractMpnFromText(item.name);
    if (item.code && !(shop?.skuIsStockCode ?? false)) {
      r.part_code = item.code;
    } else if (fromName) {
      r.part_code = fromName;
      r.issues.push({ code: 'code-from-name' });
      if (item.code) shopCode();
    } else if (item.name) {
      r.part_code = nameAsCode(packFromName(p.source.site, item.name)?.base || item.name);
      r.issues.push({ code: 'name-as-code' });
      if (item.code) shopCode();
    } else if (item.code) {
      r.part_code = item.code;
      r.issues.push({ code: 'shop-code', code_: item.code });
    } else {
      r.issues.push({ code: 'no-code' });
    }
    if (item.packSize > 1) {
      r.pack = item.packSize;
      r.why.push({ code: 'pack-extension', size: item.packSize });
    } else {
      const rule = packFromName(p.source.site, item.name);
      if (rule) {
        r.pack = rule.size;
        r.why.push({ code: 'pack-rule', size: rule.size });
      } else {
        r.why.push({ code: 'per-piece' });
      }
    }
    if (item.note) r.why.push({ code: 'note', text: item.note });
    return r;
  });
  return {
    id: ++seq, label: p.source.site ? shopLabel(p.source.site) : 'cinv', kind, rows: markDuplicates(rows), mode: 'add', edits: {},
    skipped: [], skippedCount: p.skipped + dropped, site: p.source.site,
  };
}

/** Questions that a typed count or code answers. */
const COUNT_ISSUES = new Set<Issue['code']>(['assumed-count', 'empty-count', 'no-quantity', 'not-whole', 'other-count']);
const CODE_ISSUES = new Set<Issue['code']>(['no-code', 'name-as-code', 'code-from-name', 'code-from-field', 'shop-code']);

/** A line as the owner changed it. */
function edited(r: DraftRow, e: Edit): DraftRow {
  const out = { ...r };
  if (e.include !== undefined) out.include = e.include;
  if (e.units !== undefined) {
    out.units = e.units;
    out.issues = out.issues.filter((i) => !COUNT_ISSUES.has(i.code));
    out.why = [{ code: 'count-edited' }, ...out.why.filter((w) => w.code !== 'read-from' && w.code !== 'count-edited')];
  }
  if (e.pack !== undefined) {
    out.pack = e.pack;
    out.why = [...out.why.filter((w) => !w.code.startsWith('pack-') && w.code !== 'per-piece'), { code: 'pack-edited', size: e.pack }];
  }
  if (e.part_code !== undefined) {
    out.part_code = e.part_code;
    // What was suggested for the wrong code goes with it.
    for (const f of FROM_CODE) if (out.suggested.includes(f)) (out as Record<typeof f, string | number | null>)[f] = f === 'voltage_max' || f === 'current_max' ? null : '';
    out.suggested = out.suggested.filter((f) => !(FROM_CODE as readonly string[]).includes(f));
    out.issues = out.issues.filter((i) => i.code !== 'filled-library' && !(e.part_code && CODE_ISSUES.has(i.code)));
  }
  return out;
}

/** Changes lines of the draft and remembers what was changed. */
export function editRows(d: Draft, keys: ReadonlySet<string>, change: Edit): Draft {
  const edits = { ...d.edits };
  const rows = d.rows.map((r) => {
    if (!keys.has(r.key)) return r;
    edits[r.key] = { ...edits[r.key], ...change };
    return edited(r, change);
  });
  return { ...d, edits, rows: markDuplicates(rows) };
}

/**
 * The same code on several lines is summed when written; each of them says so. On two sheets it may
 * be the same parts listed twice, so the owner has to look.
 */
export function markDuplicates(rows: DraftRow[]): DraftRow[] {
  const groups = new Map<string, { count: number; sheets: Set<string> }>();
  const codeOf = (r: DraftRow) => (r.include && r.units !== null ? r.part_code.trim().toUpperCase() : '');
  for (const r of rows) {
    const k = codeOf(r);
    if (!k) continue;
    const g = groups.get(k) ?? { count: 0, sheets: new Set<string>() };
    g.count++;
    g.sheets.add(r.sheet);
    groups.set(k, g);
  }
  return rows.map((r) => {
    const g = groups.get(codeOf(r));
    const before = r.issues.filter((i) => i.code !== 'duplicate' && i.code !== 'on-sheets');
    if (!g || g.count < 2) return before.length === r.issues.length ? r : { ...r, issues: before };
    return { ...r, issues: [...before, g.sheets.size > 1 ? { code: 'on-sheets', sheets: [...g.sheets] } : { code: 'duplicate', count: g.count }] };
  });
}

/** A number as the library compares it. */
const bare = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** LM317LZ is a variant of LM317, 74LS107 is another part than 74LS10. */
function isVariant(a: string, b: string): boolean {
  const [short, long] = [bare(a), bare(b)].sort((x, y) => x.length - y.length) as [string, string];
  return short.length > 2 && long.startsWith(short) && !/^\d/.test(long.slice(short.length));
}

type Hint = Partial<Pick<LibraryPart, 'mpn' | 'category' | 'subcategory' | 'package' | 'manufacturer' | 'description' | 'datasheet_url' | 'voltage_max' | 'current_max'>>;

/**
 * What the library or the rules know about a code. The same number says everything about the part; a
 * variant of it says only what kind of part it is, because it is made in another package, by another
 * maker or for other limits.
 */
function hintFor(code: string, lib: LibraryPart | null): { hint: Hint; source: 'library' | 'rules' } | null {
  if (lib && [lib.part_code, lib.mpn].some((n) => n && bare(n) === bare(code))) return { hint: lib, source: 'library' };
  const rule = lookupCanonical(code);
  if (rule?.match === 'exact') return { hint: rule.data, source: 'rules' };
  if (lib && isVariant(lib.part_code, code)) return { hint: { category: lib.category, subcategory: lib.subcategory }, source: 'library' };
  if (!rule || (rule.canonical && !isVariant(rule.canonical, code))) return null;
  // The size in the number of a resistor ("RC0805FR-0710KL") is read from the code itself.
  const size = (rule.canonical ? '' : lookupComponent(code)?.package) ?? '';
  return { hint: { category: rule.data.category, subcategory: rule.data.subcategory, package: /^\d{4}$/.test(size) ? size : '' }, source: 'rules' };
}

/** Fields that a suggestion for the code can fill; they go when the code changes. */
const FROM_CODE = ['category', 'subcategory', 'package', 'manufacturer', 'mpn', 'description', 'datasheet_url', 'voltage_max', 'current_max'] as const;

/** Fills empty fields from the parts library (by code) and the built-in rules, as suggestions. */
export function enrich(rows: DraftRow[], library: Array<LibraryPart | null>): DraftRow[] {
  return rows.map((r, i) => {
    // A board that carries the name of its chip ("L298N motor driver module") is no chip.
    const board = categorizeByDescription(`${r.part_code} ${r.name || r.description}`);
    const chip = hintFor(r.part_code, library[i] ?? null);
    const known = board?.category === 'Modules' && chip?.hint.category && normalizeCategory(chip.hint.category) !== 'Modules' ? null : chip;
    const out = { ...r, suggested: r.suggested.slice() };
    const fill = (hint: Hint) => {
      for (const f of FROM_CODE) {
        const v = f === 'category' && hint.category ? normalizeCategory(hint.category) : hint[f];
        if (v === undefined || v === null || v === '' || (out[f] !== '' && out[f] !== null)) continue;
        // A kind of transistor is none of the kinds of the category that the list says.
        if (f === 'subcategory' && normalizeCategory(hint.category) !== normalizeCategory(out.category)) continue;
        (out as Record<typeof f, string | number | null>)[f] = v;
        out.suggested.push(f);
      }
    };
    if (known) fill(known.hint);
    const linked = out.category ? null : kindFromLink(r.url);
    if (linked) fill(linked);
    // A category from the name when nothing else knew it ("91K 603 SMD Direnç" is an SMD resistor).
    const guess = out.category ? null : heuristicClassify({ id: 0, part_code: '', category: '', subcategory: '', description: `${r.part_code} ${r.name || r.description}`,
      manufacturer: out.manufacturer, package: out.package, notes: '', datasheet_url: '', quantity: 0 });
    if (guess) fill({ category: guess.category, subcategory: guess.subcategory });
    if (out.suggested.length === r.suggested.length) return r;
    out.issues = [...r.issues, { code: 'filled-library', source: known?.source ?? 'rules' }];
    return out;
  });
}

/** The lines that can be written: a plan says which are, and with what count. */
export function totals(rows: DraftRow[], plan?: { lines: ReadonlyMap<string, number>; idle: ReadonlySet<string> }): { lines: number; pieces: number; excluded: number; unreadable: number; check: number } {
  const sum = { lines: 0, pieces: 0, excluded: 0, unreadable: 0, check: 0 };
  for (const r of rows) {
    if (!r.include) sum.excluded++;
    else if (!isReady(r)) sum.unreadable++;
    else {
      if (needsLook(r)) sum.check++;
      if (plan?.idle.has(r.key)) continue;
      sum.lines++;
      sum.pieces += plan ? plan.lines.get(r.key) ?? 0 : pieces(r)!;
    }
  }
  return sum;
}
