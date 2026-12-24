/**
 * What an import will do, worked out before it is written: the stock of each line's part now and
 * afterwards, the parts that "Replace everything" removes, and the rows for the Rust side.
 */
import type { Component, ImportMode, ImportRow } from '../../api/types';
import { columnsOf, ownTarget, type ColumnTarget } from '../../domain/importCore';
import { UNCATEGORIZED } from '../../domain/taxonomy';
import { isAssumed, isReady, pieces, type Draft, type DraftRow } from './draft';

type Part = Pick<Component, 'id' | 'part_code' | 'quantity'>;

/**
 * The part that a line's code belongs to, found as the import writes it: the exact code first, else a
 * code that differs only in case (the oldest such part). Null for a new part.
 */
export function partLookup<T extends Part>(parts: readonly T[]): (code: string) => T | null {
  const exact = new Map<string, T>();
  const folded = new Map<string, T>();
  for (const p of parts) {
    exact.set(p.part_code, p);
    const k = p.part_code.toUpperCase();
    const seen = folded.get(k);
    if (!seen || p.id < seen.id) folded.set(k, p);
  }
  return (code) => exact.get(code.trim()) ?? folded.get(code.trim().toUpperCase()) ?? null;
}

/** What two lines have in common that go to one part: 10m and 10M can be two parts, ne555 and NE555 of a new part are one. */
const ownerOf = (find: (code: string) => Part | null, code: string): string => {
  const part = find(code);
  return part ? `#${part.id}` : code.trim().toUpperCase();
};

export interface Stock {
  /** The stock of the part now; null for a new part. */
  now: number | null;
  /** Its stock after the import, with every line of the same code. */
  after: number;
}

export interface RemovedPart {
  part_code: string;
  quantity: number;
  because: 'no-count' | 'left-out' | 'absent';
}

export interface Plan {
  /** The lines that are written, by key, with the count that each of them sends. */
  lines: Map<string, number>;
  /** Lines of "Add to stock" that have nothing to add to a part that is there. */
  idle: Set<string>;
  /** The stock of a line's part, also of a line that is not written. A left out line of a new part has none. */
  stock: Map<string, Stock>;
  /** How many parts are new. */
  fresh: number;
  removed: RemovedPart[];
}

export function planImport(rows: DraftRow[], mode: ImportMode, parts: readonly Part[]): Plan {
  const find = partLookup(parts);
  const groups = new Map<string, DraftRow[]>();
  for (const r of rows) {
    if (!isReady(r)) continue;
    const k = ownerOf(find, r.part_code);
    const g = groups.get(k);
    if (g) g.push(r);
    else groups.set(k, [r]);
  }
  const plan: Plan = { lines: new Map(), idle: new Set(), stock: new Map(), fresh: 0, removed: [] };
  /** The parts that are written, with their stock afterwards. */
  const kept = new Map<number, number>();
  for (const group of groups.values()) {
    const now = find(group[0]!.part_code)?.quantity ?? null;
    if (now === null) plan.fresh++;
    // Without a count column one piece is assumed, for a part that has no count anywhere else.
    const counted = group.some((r) => !isAssumed(r));
    const counts = group.map((r, i) => {
      if (!isAssumed(r)) return pieces(r)!;
      if (counted) return 0;
      return mode === 'add' || now === null ? pieces(r)! : i ? 0 : now;
    });
    const after = counts.reduce((a, b) => a + b, mode === 'add' ? now ?? 0 : 0);
    group.forEach((r, i) => {
      if (mode === 'add' && now !== null && !counts[i]) plan.idle.add(r.key);
      else plan.lines.set(r.key, counts[i]!);
      plan.stock.set(r.key, { now, after });
      kept.set(find(r.part_code)?.id ?? 0, after);
    });
  }
  for (const r of rows) {
    const part = plan.stock.has(r.key) ? null : find(r.part_code);
    if (part) plan.stock.set(r.key, { now: part.quantity, after: kept.get(part.id) ?? (mode === 'replace' ? 0 : part.quantity) });
  }
  if (mode === 'replace') {
    const why = new Map<number, RemovedPart['because']>();
    for (const r of rows) {
      const id = isReady(r) ? undefined : find(r.part_code)?.id;
      if (id !== undefined) why.set(id, r.include ? 'no-count' : 'left-out');
    }
    const order = ['no-count', 'left-out', 'absent'];
    plan.removed = parts.filter((p) => !kept.has(p.id))
      .map((p) => ({ part_code: p.part_code, quantity: p.quantity, because: why.get(p.id) ?? 'absent' }))
      .sort((a, b) => order.indexOf(a.because) - order.indexOf(b.because));
  }
  return plan;
}

/** The lines of a plan as the Rust side takes them, in the order of the list. */
export function toImportRows(rows: DraftRow[], plan = planImport(rows, 'add', [])): ImportRow[] {
  return rows.flatMap((r) => {
    const quantity = plan.lines.get(r.key);
    return quantity !== undefined ? [{
      part_code: r.part_code.trim(),
      quantity,
      category: r.category, subcategory: r.subcategory, package: r.package, manufacturer: r.manufacturer, mpn: r.mpn, location: r.location,
      preferred_supplier: r.preferred_supplier, description: r.description, datasheet_url: r.datasheet_url, notes: r.notes, resistance: r.resistance, tolerance: r.tolerance,
      voltage_max: r.voltage_max, current_max: r.current_max, power_rating: r.power_rating, unit_price: r.unit_price,
      custom_fields: r.custom_fields, attributes: r.attributes, suggested: r.suggested,
    }] : [];
  });
}

/** The category that a part has after the import: its own, unless the list says another one. */
export function categoryAfter(r: Pick<DraftRow, 'category' | 'suggested'>, part: Component | null, adding: boolean): string {
  const own = part?.category ?? '';
  return (own && own !== UNCATEGORIZED && (adding || !r.category || r.suggested.includes('category')) ? own : r.category) || UNCATEGORIZED;
}

/** What the lines of a part can say: the fields that have a column on the sheet of one of them. */
interface Read {
  fields: Set<ColumnTarget>;
  attributes: boolean;
}

/** Fields that a list from the extension has. */
const CINV_FIELDS: ColumnTarget[] = ['part_code', 'description', 'quantity', 'category', 'notes'];

function readPerPart(d: Draft, lines: DraftRow[], find: (code: string) => Part | null): Map<string, Read> {
  const { tables = [], map = {} } = d.table ?? {};
  const sheets = tables.map((t) => ({ fields: columnsOf(t.rows).flatMap((c) => map[c] ?? []), attributes: t.attributes.length > 0 }));
  const out = new Map<string, Read>();
  for (const r of lines) {
    const sheet = d.table ? sheets[Number(r.key.split('.')[0])]! : { fields: CINV_FIELDS, attributes: false };
    const code = ownerOf(find, r.part_code);
    const read = out.get(code);
    if (!read) out.set(code, { fields: new Set(sheet.fields), attributes: sheet.attributes });
    else {
      for (const f of sheet.fields) read.fields.add(f);
      read.attributes ||= sheet.attributes;
    }
  }
  return out;
}

const KEPT_FIELDS = ['category', 'subcategory', 'package', 'manufacturer', 'mpn', 'location', 'preferred_supplier', 'description', 'datasheet_url', 'notes',
  'resistance', 'tolerance', 'voltage_max', 'current_max', 'power_rating', 'unit_price'] as const;

/**
 * "Replace everything" writes every part anew. A list without a column for the storage place knows
 * nothing about it, so the part keeps its own; the same goes for the owner's columns and the parameters.
 */
function keepUnread(row: ImportRow, part: Component, read: Read): ImportRow {
  const out = { ...row, custom_fields: { ...row.custom_fields }, suggested: row.suggested?.slice() ?? [] };
  for (const f of KEPT_FIELDS) {
    if (read.fields.has(f) || part[f] === '' || part[f] === null || (f === 'category' && part[f] === UNCATEGORIZED)) continue;
    (out as Record<typeof f, string | number | null>)[f] = part[f];
    out.suggested = out.suggested.filter((x) => x !== f);
  }
  for (const [k, v] of Object.entries(part.custom_fields)) if (!read.fields.has(ownTarget(k))) out.custom_fields[k] = v;
  if (!read.attributes) out.attributes = part.attributes;
  return out;
}

/** What is sent for the draft as it stands. */
export function importRows(d: Draft, parts: readonly Component[], plan = planImport(d.rows, d.mode, parts)): ImportRow[] {
  const lines = d.rows.filter((r) => plan.lines.has(r.key));
  const find = partLookup(parts);
  const read = readPerPart(d, lines, find);
  return toImportRows(lines, plan).map((row, i) => {
    const line = lines[i]!;
    const part = find(row.part_code);
    if (!part) return row;
    // The kind that was suggested belongs to the category of the line, not to another one that the part keeps.
    const fits = !line.suggested.includes('subcategory') || categoryAfter(line, part, d.mode === 'add') === (line.category || UNCATEGORIZED);
    const fitting = fits ? row : { ...row, subcategory: '', suggested: line.suggested.filter((f) => f !== 'subcategory') };
    return d.mode === 'replace' ? keepUnread(fitting, part, read.get(ownerOf(find, row.part_code))!) : fitting;
  });
}
