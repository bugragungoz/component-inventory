/**
 * File readers for the import: CSV (UTF-8, UTF-16 or the Turkish Windows code page), Excel (every
 * sheet with recognizable headers) and a plain JSON list of parts. PDF files: `pdf.ts`.
 */
import { detectDelimiter, tableToRows, type RawRow, type TableRows } from '../../domain/importCore';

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
 * keyed by its field names, read like a spreadsheet; nested values (attributes) are left out.
 * Returns null when the text is not such a list.
 */
export function rowsFromJson(text: string): RawRow[] | null {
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
  const rows: RawRow[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const row: RawRow = {};
    for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
      if (v === null || v === undefined) row[k] = '';
      else if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') row[k] = String(v);
    }
    if (Object.keys(row).length) rows.push(row);
  }
  return rows;
}

/** The apostrophe the app's CSV export puts before a text that a spreadsheet would run as a formula. */
const unprotected = (cell: string) => cell.replace(/^'(?=[=+\-@])/, '');

export function rowsFromCsv(bytes: Uint8Array): TableRows {
  return tableToRows(parseCsv(decodeText(bytes)).map((r) => r.map(unprotected)));
}

/** Every sheet whose header row has at least one known column; rows keep their sheet's headers. */
export async function rowsFromXlsx(bytes: Uint8Array): Promise<{ rows: RawRow[]; sheets: string[] }> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(bytes, { type: 'array', cellDates: false, cellFormula: false, cellHTML: false });
  const rows: RawRow[] = [];
  const sheets: string[] = [];
  for (const name of wb.SheetNames) {
    const sheet = wb.Sheets[name];
    if (!sheet) continue;
    const table = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: '', blankrows: false });
    const parsed = tableToRows(table);
    if (parsed.recognized > 0 && parsed.rows.length) {
      rows.push(...parsed.rows);
      sheets.push(name);
    }
  }
  return { rows, sheets };
}
