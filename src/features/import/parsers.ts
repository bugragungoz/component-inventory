/**
 * File readers for the import: CSV (UTF-8, UTF-16 or the Turkish Windows code page), Excel (every
 * sheet) and a plain JSON list of parts. PDF files: `pdf.ts`.
 */
import type { CellObject, WorkSheet } from 'xlsx';
import { columnsOf, detectDelimiter, lineText, NumberCell, plainNumber, tableToRows, type RawNumbers, type RawRow } from '../../domain/importCore';
import { sourceTable, type SourceTable } from './draft';

export const MAX_FILE_BYTES = 30 * 1024 * 1024;

/** UTF-16 (Excel's "Unicode Text") has a byte order mark, or a zero byte beside every Latin letter. */
function utf16(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  const head = bytes.subarray(0, 200);
  const zeros = (at: number) => head.filter((b, i) => b === 0 && i % 2 === at).length;
  if (zeros(1) > head.length / 4) return 'utf-16le';
  return zeros(0) > head.length / 4 ? 'utf-16be' : null;
}

/** UTF-16, UTF-8 when it decodes cleanly, otherwise Windows-1254 (what Turkish Excel writes). */
export function decodeText(bytes: Uint8Array): string {
  const wide = utf16(bytes);
  if (wide) return new TextDecoder(wide).decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1254').decode(bytes);
  }
}

/** RFC 4180 CSV with the delimiter guessed from the first lines (comma, semicolon or tab). */
export function parseCsv(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** The keys under which a JSON file may hold its list of parts. */
const JSON_LIST_KEYS = ['components', 'items', 'parts', 'rows', 'inventory', 'data'];

/**
 * A plain JSON list of parts: this app's own JSON export and Drive copy, the old app's export, or any
 * array of objects (also one held under `components`, `items`, `parts`...). Each object becomes a row
 * keyed by its field names, read like a spreadsheet. The values of the owner's own columns stand
 * beside them under their column key, one with the name of a field as "tolerance (2)"; the parameters
 * are kept as they are.
 * Returns null when the text is not such a list.
 */
export function tableFromJson(text: string): SourceTable | null {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
  const list = Array.isArray(data)
    ? data
    : data && typeof data === 'object'
      ? JSON_LIST_KEYS.map((k) => (data as Record<string, unknown>)[k]).find(Array.isArray) ?? null
      : null;
  if (!list) return null;
  const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const table = sourceTable([]);
  let hasAttributes = false;
  for (const item of list) {
    if (!isObject(item)) continue;
    const row: RawRow = {};
    const numbers: RawNumbers = {};
    for (const [k, v] of [...Object.entries(item), ...(isObject(item.custom_fields) ? Object.entries(item.custom_fields).map(([k, v]) => [k in item ? `${k} (2)` : k, v] as const) : [])]) {
      if (v === null || v === undefined) row[k] = '';
      else if (typeof v === 'string' || typeof v === 'boolean') row[k] = String(v);
      else if (typeof v === 'number') {
        row[k] = plainNumber(v);
        numbers[k] = v;
      }
    }
    if (!Object.keys(row).length) continue;
    table.rows.push(row);
    table.numbers.push(numbers);
    table.attributes.push(isObject(item.attributes) ? item.attributes : {});
    hasAttributes ||= 'attributes' in item;
  }
  if (!hasAttributes) table.attributes = [];
  return table;
}

/** The apostrophe the app's CSV export puts before a text that a spreadsheet would run as a formula. */
const unprotected = (cell: string) => cell.replace(/^'(?=[=+\-@])/, '');

export function tableFromCsv(bytes: Uint8Array): SourceTable {
  return sourceTable(tableToRows(parseCsv(decodeText(bytes)).map((r) => r.map(unprotected))));
}

/** A number the sheet shows as digits only, or as "8.68E+12"; with leading zeros or a word it is a code. */
const DIGITS_RE = /^-?(?!0\d)[\d.,\s]+$|^-?\d(?:\.\d+)?E[+-]?\d+$/i;

/**
 * A cell of a sheet. A number is its value, because the format may show 5 as "5.000" and a barcode as
 * "8.68E+12". A date and a percentage are numbers inside too, but no count: they stay as shown.
 */
function cellValue(c: CellObject | undefined, isDate: (format: string) => boolean): unknown {
  if (!c) return '';
  const shown = (c.w ?? '').trim();
  if (c.t === 's') return c.v;
  const format = String(c.z ?? '');
  if (c.t !== 'n' || typeof c.v !== 'number' || format.includes('%') || isDate(format)) return shown;
  const plain = plainNumber(c.v);
  return new NumberCell(Number(plain), !shown || DIGITS_RE.test(shown) ? plain : shown);
}

/** Every sheet that has lines, in the order of the workbook. Hidden ones are there too, switched off. */
export async function tablesFromXlsx(bytes: Uint8Array): Promise<SourceTable[]> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(bytes, { type: 'array', dense: true, cellNF: true, cellDates: false, cellFormula: false, cellHTML: false });
  const isDate = (format: string): boolean => XLSX.SSF.is_date(format) as boolean;
  const cells = (sheet: WorkSheet | undefined) => Array.from(sheet?.['!data'] ?? [], (row) => Array.from(row ?? [], (c) => cellValue(c, isDate)));
  return wb.SheetNames
    .map((name, i) => sourceTable(tableToRows(cells(wb.Sheets[name])), name, !!wb.Workbook?.Sheets?.[i]?.Hidden))
    .filter((t) => t.rows.length > 0);
}

/** The first columns of the sheet that the app's own Excel export starts with. */
const SUMMARY_COLUMNS = ['Part Code', 'Category', 'Subcategory', 'Quantity', 'Package', 'Manufacturer'];

/**
 * The app's own export has every part on its first sheet and again on the sheet of its category: only
 * the first is read, or every count would be doubled. A line that says something else on its other
 * sheet is pointed out, because the owner changed it there. Null for any other workbook.
 */
export function ownExport(tables: SourceTable[]): { tables: SourceTable[]; repeats: string[] } | null {
  const summary = tables.find((t) => t.name === 'Summary' && SUMMARY_COLUMNS.every((c, i) => columnsOf(t.rows)[i] === c));
  if (!summary) return null;
  const at = new Map(summary.rows.map((r, i) => [r['Part Code'], i]));
  const read: SourceTable = { ...summary, on: true, skipped: summary.skipped.slice(), remarks: new Map() };
  const others: SourceTable[] = [];
  const repeats: string[] = [];
  for (const t of tables) {
    if (t === summary) continue;
    const columns = columnsOf(t.rows);
    if (!columns.includes('Part Code') || !columns.includes('Quantity')) {
      others.push({ ...t, on: false });
      continue;
    }
    repeats.push(t.name);
    for (const r of t.rows) {
      const i = at.get(r['Part Code']!);
      const count = r.Quantity ?? '';
      if (i === undefined) read.skipped.push(`${t.name}: ${lineText(Object.values(r))}`);
      else if (count !== summary.rows[i]!.Quantity) read.remarks.set(i, { code: 'other-count', sheet: t.name, count });
    }
  }
  return { tables: [read, ...others], repeats };
}
