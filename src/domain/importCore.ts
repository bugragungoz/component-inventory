/**
 * Column mapping and cleaning for table imports (CSV, Excel, PDF tables). Ported from the old app's
 * import_core.js: one map of usual header words, folded so that case and accents do not matter. The
 * names the screens show for the fields are known in every language.
 */
import { inEveryLanguage } from '../i18n';
import { fold } from './search';

export type ImportField =
  | 'part_code' | 'category' | 'subcategory' | 'quantity' | 'package' | 'manufacturer' | 'preferred_supplier'
  | 'mpn' | 'location' | 'resistance' | 'tolerance' | 'voltage_max' | 'current_max' | 'power_rating' | 'description' | 'notes'
  | 'datasheet_url' | 'unit_price';

export const IMPORT_FIELDS: ImportField[] = [
  'part_code', 'description', 'quantity', 'category', 'subcategory', 'package', 'manufacturer', 'mpn',
  'preferred_supplier', 'location', 'resistance', 'tolerance', 'voltage_max', 'current_max', 'power_rating', 'datasheet_url', 'unit_price', 'notes',
];

export type RawRow = Record<string, string>;
/** The cells of a row that hold a number, not a text that looks like one (Excel, JSON). */
export type RawNumbers = Record<string, number>;

/** A column of the owner's, by its key: `cc_...`, or any other name when it came from the old app. */
export type OwnColumn = string & {};
/** What a column of a file can feed. */
export type ColumnTarget = ImportField | OwnColumn;
export const isOwnColumn = (target: string): target is OwnColumn => !(IMPORT_FIELDS as string[]).includes(target);
/** The old app allowed own columns with the key of a field ("tolerance"); as a target such a key is marked. */
const OWN = 'own.';
export const ownTarget = (key: string): OwnColumn => (isOwnColumn(key) ? key : OWN + key);
export const ownKey = (target: OwnColumn): string => (target.startsWith(OWN) && !isOwnColumn(target.slice(OWN.length)) ? target.slice(OWN.length) : target);

export type MappedRow = Partial<Record<ColumnTarget, string>>;

/** A cell that holds a number: `text` is what it reads as a code or a name, the value is what counts. */
export class NumberCell {
  constructor(readonly value: number, readonly text: string) {}
  toString(): string {
    return this.text;
  }
}

/** A number as plain digits, without an exponent and without the noise of 0.1 * 30. */
export function plainNumber(n: number): string {
  return Number.isSafeInteger(n) ? String(n) : new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 15 }).format(n);
}

export const HEADER_MAP: Record<string, ImportField> = {
  'part_code': 'part_code', 'part code': 'part_code', 'partcode': 'part_code',
  'part': 'part_code', 'code': 'part_code', 'sku': 'part_code', 'item': 'part_code',
  'item code': 'part_code', 'item no': 'part_code', 'item number': 'part_code',
  'ref': 'part_code', 'reference': 'part_code', 'designator': 'part_code',
  'component': 'part_code',
  'parca_kodu': 'part_code', 'parca kodu': 'part_code', 'parcakodu': 'part_code',
  'parcakod': 'part_code', 'parca': 'part_code',
  'urun_kodu': 'part_code', 'urun kodu': 'part_code', 'urunkodu': 'part_code',
  'urun no': 'part_code', 'urun_no': 'part_code',
  'malzeme kodu': 'part_code', 'malzeme_kodu': 'part_code', 'malzeme no': 'part_code',
  'stok kodu': 'part_code', 'stok_kodu': 'part_code', 'stokkodu': 'part_code',
  'siparis kodu': 'part_code', 'siparis_kodu': 'part_code',
  'katalog no': 'part_code', 'katalog_no': 'part_code', 'katalogno': 'part_code',
  'barkod': 'part_code', 'barcode': 'part_code',
  'category': 'category', 'cat': 'category', 'type': 'category', 'group': 'category',
  'component type': 'category',
  'kategori': 'category', 'kat': 'category', 'tur': 'category', 'grup': 'category',
  'subcategory': 'subcategory', 'sub': 'subcategory', 'sub_category': 'subcategory',
  'sub category': 'subcategory', 'subcat': 'subcategory', 'subgroup': 'subcategory',
  'alt_kategori': 'subcategory', 'alt kategori': 'subcategory', 'altkategori': 'subcategory',
  'alt kat': 'subcategory', 'alt grup': 'subcategory',
  'quantity': 'quantity', 'qty': 'quantity', 'stock': 'quantity', 'count': 'quantity',
  'amount': 'quantity', 'units': 'quantity', 'stok': 'quantity', 'ordered qty': 'quantity',
  'order qty': 'quantity', 'siparis adedi': 'quantity', 'adet': 'quantity', 'miktar': 'quantity',
  'stok miktari': 'quantity', 'toplam adet': 'quantity', 'net adet': 'quantity',
  'kalan adet': 'quantity', 'siparis miktari': 'quantity', 'talep miktari': 'quantity',
  'package': 'package', 'footprint': 'package', 'pkg': 'package', 'case': 'package',
  'housing': 'package', 'enclosure': 'package', 'paket': 'package', 'kasa': 'package',
  'manufacturer': 'manufacturer', 'mfr': 'manufacturer', 'brand': 'manufacturer',
  'make': 'manufacturer', 'mfgr': 'manufacturer',
  'uretici': 'manufacturer', 'marka': 'manufacturer', 'firma': 'manufacturer',
  'tedarikci': 'preferred_supplier', 'supplier': 'preferred_supplier', 'vendor': 'preferred_supplier',
  'satici': 'preferred_supplier', 'magaza': 'preferred_supplier',
  'mpn': 'mpn', 'manufacturer part number': 'mpn', 'part number': 'mpn', 'model': 'mpn',
  'model no': 'mpn', 'model number': 'mpn', 'mfr part number': 'mpn', 'mfr pn': 'mpn',
  'uretici parca no': 'mpn', 'uretici parca kodu': 'mpn', 'uretici kodu': 'mpn',
  'manufacturer code': 'mpn',
  'parca numarasi': 'mpn', 'parca no': 'mpn',
  'location': 'location', 'bin': 'location', 'storage': 'location', 'shelf': 'location',
  'drawer': 'location', 'slot': 'location', 'rack': 'location', 'warehouse': 'location',
  'konum': 'location', 'depo': 'location', 'raf': 'location', 'kutu': 'location',
  'voltage_max': 'voltage_max', 'voltage max': 'voltage_max', 'vmax': 'voltage_max',
  'v max': 'voltage_max', 'max voltage': 'voltage_max', 'voltage': 'voltage_max',
  'gerilim': 'voltage_max', 'gerilim_max': 'voltage_max', 'gerilim max': 'voltage_max',
  'current_max': 'current_max', 'current max': 'current_max', 'imax': 'current_max',
  'i max': 'current_max', 'max current': 'current_max', 'current': 'current_max',
  'akim': 'current_max', 'akim_max': 'current_max', 'akim max': 'current_max',
  'description': 'description', 'desc': 'description', 'info': 'description', 'details': 'description',
  'specification': 'description', 'spec': 'description', 'product name': 'description',
  'product description': 'description', 'product_name': 'description',
  'name': 'description', 'aciklama': 'description', 'tanim': 'description', 'bilgi': 'description',
  'urun adi': 'description', 'urun_adi': 'description', 'urun tanimi': 'description', 'urun_tanimi': 'description',
  'malzeme adi': 'description', 'malzeme_adi': 'description', 'malzeme tanimi': 'description', 'malzeme_tanimi': 'description',
  'stok adi': 'description', 'stok_adi': 'description', 'stok tanimi': 'description', 'stok_tanimi': 'description',
  'urun bilgisi': 'description', 'urun_bilgisi': 'description', 'malzeme cinsi': 'category', 'urun grubu': 'category',
  'urun tipi': 'category', 'cins': 'category', 'tip': 'category',
  'olcu': 'package', 'olculer': 'package', 'boyut': 'package', 'kilif': 'package',
  'notes': 'notes', 'note': 'notes', 'comment': 'notes', 'comments': 'notes', 'remarks': 'notes',
  'not': 'notes', 'notlar': 'notes', 'yorum': 'notes',
  'datasheet_url': 'datasheet_url', 'datasheet': 'datasheet_url', 'datasheet url': 'datasheet_url',
  'unit_price': 'unit_price', 'price': 'unit_price', 'unit price': 'unit_price',
  'cost': 'unit_price', 'unit cost': 'unit_price', 'birim fiyat': 'unit_price', 'fiyat': 'unit_price',
  // merged from the former import.js copy
  'ambalaj': 'package', 'oem': 'manufacturer', 'mfg pn': 'mpn', 'manufacturer pn': 'mpn', 'room': 'location', 'gozde': 'location', 'bolme': 'location', 'dolap': 'location', 'rated voltage': 'voltage_max', 'working voltage': 'voltage_max', 'max gerilim': 'voltage_max', 'voltaj': 'voltage_max', 'rated current': 'current_max', 'max akim': 'current_max', 'detay': 'description', 'mal adi': 'description', 'komponent adi': 'description', 'komponent': 'description', 'parcaaciklamasi': 'description', 'parca aciklamasi': 'description', 'urun aciklamasi': 'description', 'malzeme aciklamasi': 'description', 'remark': 'notes', 'memo': 'notes', 'aciklamalar': 'notes', 'gozlem': 'notes', 'ds url': 'datasheet_url', 'ds': 'datasheet_url', 'pdf': 'datasheet_url', 'pdf url': 'datasheet_url', 'each': 'unit_price', 'birim maliyet': 'unit_price', 'tl fiyat': 'unit_price', 'usd fiyat': 'unit_price', 'kdv haric fiyat': 'unit_price', 'kdv haric birim fiyat': 'unit_price', 'kdvsiz fiyat': 'unit_price', 'liste fiyati': 'unit_price', 'satis fiyati': 'unit_price', 'net fiyat': 'unit_price', 'net birim fiyat': 'unit_price',
  // usual names in the lists of shops, stores and accounting programs
  'kod': 'part_code', 'urun kod': 'part_code', 'malzeme kod': 'part_code', 'stok kod': 'part_code', 'stok no': 'part_code',
  'mal hizmet': 'description', 'mal/hizmet': 'description', 'mal ve hizmet': 'description', 'mal hizmet adi': 'description', 'mal hizmet aciklamasi': 'description', 'mal hizmet cinsi': 'description',
  'urun': 'description', 'urun ismi': 'description', 'parca adi': 'description', 'parca ismi': 'description', 'parca tanimi': 'description', 'malzeme': 'description', 'malzeme ismi': 'description',
  'isim': 'description', 'ad': 'description', 'adi': 'description', 'product': 'description', 'part name': 'description', 'part description': 'description', 'item name': 'description', 'item description': 'description',
  'adedi': 'quantity', 'miktari': 'quantity', 'urun adedi': 'quantity', 'urun miktari': 'quantity', 'parca adedi': 'quantity', 'parca sayisi': 'quantity', 'toplam miktar': 'quantity',
  'siparis adet': 'quantity', 'siparis edilen adet': 'quantity', 'siparis edilen miktar': 'quantity',
  'stok adet': 'quantity', 'stok adedi': 'quantity', 'mevcut adet': 'quantity', 'mevcut miktar': 'quantity', 'mevcut stok': 'quantity', 'eldeki adet': 'quantity', 'eldeki miktar': 'quantity', 'kalan miktar': 'quantity', 'kalan stok': 'quantity',
  'ordered': 'quantity', 'quantity ordered': 'quantity', 'qty ordered': 'quantity', 'ordered quantity': 'quantity', 'order quantity': 'quantity', 'total qty': 'quantity', 'total quantity': 'quantity', 'pieces': 'quantity', 'pcs': 'quantity',
  'in stock': 'quantity', 'on hand': 'quantity', 'quantity on hand': 'quantity', 'qty on hand': 'quantity', 'stock qty': 'quantity', 'stock quantity': 'quantity', 'quantity available': 'quantity', 'qty available': 'quantity',
  'part no': 'mpn', 'mfr no': 'mpn', 'mfr part': 'mpn', 'mfr part no': 'mpn', 'mfg no': 'mpn', 'mfg part': 'mpn', 'mfg part no': 'mpn', 'mfg part number': 'mpn', 'manufacturer no': 'mpn', 'manufacturer part': 'mpn', 'manufacturer part no': 'mpn',
  'manufacture part number': 'mpn', 'uretici no': 'mpn', 'uretici kod': 'mpn', 'uretici urun kodu': 'mpn', 'uretici stok kodu': 'mpn',
  'mfg': 'manufacturer', 'manufacturer name': 'manufacturer', 'uretici adi': 'manufacturer', 'uretici firma': 'manufacturer',
  'supplier name': 'preferred_supplier', 'tedarikci adi': 'preferred_supplier', 'tedarikci firma': 'preferred_supplier',
  'place': 'location', 'storage place': 'location', 'storage location': 'location', 'bin location': 'location', 'yer': 'location', 'yeri': 'location', 'depo yeri': 'location', 'raf no': 'location', 'raf yeri': 'location',
  'kutu no': 'location', 'dolap no': 'location', 'cekmece': 'location', 'cekmece no': 'location', 'goz': 'location', 'goz no': 'location',
  'degeri': 'resistance', 'direnc degeri': 'resistance', 'capacitance': 'resistance', 'inductance': 'resistance', 'tol': 'tolerance',
  'watt': 'power_rating', 'power rating': 'power_rating', 'rated power': 'power_rating', 'max power': 'power_rating', 'max guc': 'power_rating',
  'price each': 'unit_price', 'price per unit': 'unit_price',
  // German
  'artikelnummer': 'part_code', 'artikelnr': 'part_code', 'artikel nr': 'part_code', 'art nr': 'part_code', 'bestellnummer': 'part_code', 'bestellnr': 'part_code', 'bestell nr': 'part_code',
  'teilenummer': 'part_code', 'teilenr': 'part_code', 'teile nr': 'part_code', 'bauteil': 'part_code',
  'artikel': 'description', 'artikelbezeichnung': 'description', 'bezeichnung': 'description', 'produkt': 'description', 'produktname': 'description', 'produktbezeichnung': 'description',
  'anzahl': 'quantity', 'stuck': 'quantity', 'stk': 'quantity', 'stuckzahl': 'quantity', 'gesamtmenge': 'quantity', 'bestellmenge': 'quantity', 'bestellte menge': 'quantity', 'bestand': 'quantity', 'lagerbestand': 'quantity',
  'marke': 'manufacturer', 'herstellernummer': 'mpn', 'herstellernr': 'mpn', 'hersteller nr': 'mpn', 'hersteller teilenummer': 'mpn', 'hersteller teile nr': 'mpn', 'hersteller artikelnummer': 'mpn',
  'lagerplatz': 'location', 'fach': 'location', 'schublade': 'location', 'regal': 'location', 'bauform': 'package', 'gruppe': 'category', 'warengruppe': 'category',
  'spannung': 'voltage_max', 'strom': 'current_max', 'preis': 'unit_price', 'einzelpreis': 'unit_price', 'datenblatt': 'datasheet_url',
  'bemerkung': 'notes', 'bemerkungen': 'notes', 'anmerkung': 'notes', 'anmerkungen': 'notes', 'notiz': 'notes', 'kommentar': 'notes',
};

/** A unit in brackets says nothing new ("Miktar (adet)"), a total does: "Fiyat (toplam)" is not the price of one. */
const BRACKETS = /[([](?![^)\]]*(?:toplam|total|gesamt))[^)\]]*[)\]]/g;

/** A header as it is looked up: folded, "#" as "no", without brackets, punctuation and currency. */
function headerKey(h: string): string {
  return fold(String(h).normalize('NFKC'))
    .replace(BRACKETS, ' ')
    .replace(/#/g, ' no ')
    .replace(/[\s_.:*/\\₺$€£-]+/g, ' ')
    .trim()
    .replace(/ (?:tl|try|usd|eur)$/, '');
}

let headerWords: Map<string, ImportField> | null = null;

export function normalizeHeader(h: string): ImportField | null {
  if (!headerWords) {
    headerWords = new Map(Object.entries(HEADER_MAP).map(([word, field]) => [headerKey(word), field]));
    for (const field of IMPORT_FIELDS) {
      for (const word of [field, ...inEveryLanguage(`field.${field}`)]) headerWords.set(headerKey(word), field);
    }
  }
  return headerWords.get(headerKey(h)) ?? null;
}

/** How many of the first lines can hold the header. Title lines, dates and addresses come before it. */
const HEADER_LINES = 20;

/** The delimiter that gives a known header in one of the first lines, else the one that splits them most. */
export function detectDelimiter(text: string): string {
  const lines = text.split(/[\r\n]+/, HEADER_LINES * 2).filter((l) => l.trim()).slice(0, HEADER_LINES);
  let best = ',';
  let bestScore = -1;
  for (const d of ['\t', ';', ',']) {
    const cells = lines.map((l) => l.replace(/"(?:[^"]|"")*"/g, (q) => q.slice(1, -1).split(d).join(' ')).split(d));
    const known = Math.max(0, ...cells.map((c) => (c.length > 1 ? c.filter((v) => normalizeHeader(v)).length : 0)));
    const score = known * 10_000 + cells.reduce((sum, c) => sum + c.length - 1, 0);
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

/** Which source column feeds which field. Built from the headers, editable on the review screen. */
export type ColumnMap = Record<string, ColumnTarget | null>;

/** Two columns are on one sheet when a row has both. */
function onOneSheet(rows: RawRow[], a: string, b: string): boolean {
  return rows.some((r) => a in r && b in r);
}

/** What was ordered goes before a plain count, then sums, what was asked for, a stock, and last a word that can be money. */
function countRank(header: string): number {
  const key = headerKey(header);
  if (/siparis|order|bestell/.test(key)) return 0;
  if (/amount/.test(key)) return 5;
  if (/stok|stock|hand|available|mevcut|elde|kalan|bestand/.test(key)) return 4;
  if (/talep/.test(key)) return 3;
  return /toplam|total|gesamt|net/.test(key) ? 2 : 1;
}

/** The columns that can be the count, the best one first. A column without a single value goes last. */
export function countColumns(rows: RawRow[], headers: string[]): string[] {
  const empty = (h: string) => !rows.some((r) => String(r[h] ?? '').trim());
  return headers.filter((h) => normalizeHeader(h) === 'quantity')
    .map((h) => ({ h, rank: countRank(h) + (empty(h) ? 10 : 0) }))
    .sort((a, b) => a.rank - b.rank)
    .map((c) => c.h);
}

/** The names that the app's own files and screens give to a field; the usual names of others give way to an own column. */
let appWords: Set<string> | null = null;
const EXPORT_WORDS = ['Supplier', 'V Max', 'I Max', 'Value', 'Tolerance', 'Power (W)', 'Datasheet'];

/** The own column that a header means: by its key (JSON), or by its label, which also comes back as "Value (2)" beside the field of that name. */
function ownColumnFor(header: string, headers: string[], own: ReadonlyArray<{ col_key: string; col_label: string }>): OwnColumn | null {
  if (isOwnColumn(header) && own.some((c) => c.col_key === header)) return header;
  const first = header.replace(/ \(\d+\)$/, '');
  const again = first !== header && headers.includes(first);
  const hit = own.find((c) => fold(c.col_label.trim()) === fold(again ? first : header)) ?? (again ? own.find((c) => c.col_key === first) : undefined);
  if (!hit) return null;
  appWords ??= new Set([...EXPORT_WORDS, ...IMPORT_FIELDS.flatMap((f) => [f, ...inEveryLanguage(`field.${f}`)])].map(headerKey));
  return again || !appWords.has(headerKey(header)) ? ownTarget(hit.col_key) : null;
}

/** The columns by their headers. One column of a sheet feeds the count: two would mix the shop's stock with what was ordered. */
export function guessColumnMap(rows: RawRow[], own: ReadonlyArray<{ col_key: string; col_label: string }> = []): ColumnMap {
  const headers = columnsOf(rows);
  const map: ColumnMap = {};
  for (const h of headers) map[h] = ownColumnFor(h, headers, own) ?? normalizeHeader(h);
  const taken: string[] = [];
  for (const h of countColumns(rows, headers)) {
    if (map[h] !== 'quantity') continue;
    if (taken.some((t) => onOneSheet(rows, t, h))) map[h] = null;
    else taken.push(h);
  }
  return map;
}

/** The map after the owner chose a field for a column. A new count column takes over from the one beside it. */
export function chooseField(rows: RawRow[], map: ColumnMap, column: string, field: ColumnTarget | null): ColumnMap {
  const next: ColumnMap = { ...map, [column]: field };
  if (field === 'quantity') {
    for (const h of Object.keys(next)) if (h !== column && next[h] === 'quantity' && onOneSheet(rows, h, column)) next[h] = null;
  }
  return next;
}

/** Every column of the rows, in order (sheets can have different ones). */
export function columnsOf(rows: RawRow[]): string[] {
  const names = new Set<string>();
  for (const r of rows) for (const h of Object.keys(r)) names.add(h);
  return [...names];
}

/** A line of a table as fields, with the column each value came from. */
export interface MappedLine {
  /** Its position in the rows. */
  index: number;
  values: MappedRow;
  /** Values that are numbers in the file already: nothing to read, so nothing to read wrong. */
  numbers: Partial<Record<ColumnTarget, number>>;
  from: Partial<Record<ColumnTarget, string>>;
}

/** Applies a column map. Several columns may feed one field (sheets with different headers); the
 *  first non-empty one, in column order, wins. */
export function applyColumnMap(rows: RawRow[], map: ColumnMap, numbers: RawNumbers[] = []): MappedLine[] {
  const mappedKeys = Object.keys(map).filter((k) => map[k]);
  return rows.map((row, index) => {
    const line: MappedLine = { index, values: {}, numbers: {}, from: {} };
    for (const k of mappedKeys) {
      if (!(k in row)) continue;
      const f = map[k]!;
      if (line.values[f]) continue;
      line.values[f] = String(row[k] ?? '').trim();
      line.from[f] = k;
      const n = numbers[index]?.[k];
      if (n !== undefined) line.numbers[f] = n;
    }
    return line;
  });
}

const SUMMARY_LABEL_RE =
  /^(ara\s*toplam|genel\s*toplam|toplam(\s*tutar)?|kdv(\s*(toplam|tutari|dahil|haric))?|kargo(\s*(ucreti|tutari|bedeli))?|indirim|odenecek(\s*tutar)?|sub\s*total|subtotal|grand\s*total|total|shipping|tax|vat|discount)(\s*\(.*\))?$/;

export function isSummaryRow(cells: unknown[]): boolean {
  return cells.some((c) => {
    const v = fold(String(c ?? '')).replace(/[:.]+$/, '').trim();
    return v !== '' && SUMMARY_LABEL_RE.test(v);
  });
}

/** PDF table rows: repeated page headers are dropped and the table ends at the first totals row. */
export function cropPdfTableRows(rows: RawRow[]): RawRow[] {
  if (!rows.length) return [];
  const headers = Object.keys(rows[0]!);
  const out: RawRow[] = [];
  for (const row of rows) {
    const cells = headers.map((h) => row[h]);
    if (isSummaryRow(cells)) break;
    const repeated = headers.filter((h) => h && String(row[h] ?? '').trim().toLowerCase() === h.toLowerCase()).length;
    if (repeated >= 2) continue;
    out.push(row);
  }
  return out;
}

/** Scores a candidate header row: +3 for a known header, +1 for a text-like cell. */
export function headerRowScore(cells: unknown[]): number {
  let score = 0;
  for (const cell of cells) {
    const v = String(cell ?? '').trim();
    if (!v || v.length > 80) continue;
    if (normalizeHeader(v)) score += 3;
    else if (Number.isNaN(Number(v)) && !/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(v)) score += 1;
  }
  return score;
}

const cellText = (c: unknown) => String(c ?? '').trim();

/** A line as text, for the owner to recognize it. */
export function lineText(cells: unknown[]): string {
  return cells.map(cellText).filter(Boolean).join(' | ');
}

/** Opens a line that adds up the others, whatever else is on it. */
const TOTAL_WORD = /^(?:(?:ara|genel|grand|sub)\s*)?(?:toplam|total)(?:\s*(?:adet|miktar|tutar|fiyat|kalem|stok|urun|parca|qty|quantity|pieces|parts|items|price|amount|cost))?$|^(?:zwischen|gesamt)?summe$|^gesamt(?:menge|betrag|preis|anzahl)?$|^yekun$/;
/** Costs an invoice lists below the parts; a line of them has nothing but amounts beside the word. */
const COST_WORD = /^(?:mwst|ust|versand(?:kosten)?|porto|rabatt)$/;
const AMOUNT = /^[-+(]?\s*[%₺$€£]?\s*\d[\d.,\s]*\s*(?:%|tl|try|₺|usd|\$|eur|€|£|adet|ad|kalem|parca|urun|cesit|pcs|pieces|parts|items|stk|stuck)?\)?$/;

/** A line that adds up the lines above it ("TOPLAM | 15"): no part, although it has a name and a count. */
export function isTotalsLine(cells: unknown[]): boolean {
  let words = 0;
  for (const c of cells) {
    const text = fold(cellText(c)).replace(/\s+/g, ' ');
    if (!text || AMOUNT.test(text)) continue;
    const word = text.replace(/[\s:]+[-+]?[₺$€£]?\d[\d.,\s]*(?:tl|try|₺|usd|\$|eur|€|£|adet)?$/, '').replace(/\s*[([][^)\]]*[)\]]$/, '').replace(/[\s:.]+$/, '');
    if (TOTAL_WORD.test(word)) {
      if (!words) return true;
    } else if (!COST_WORD.test(word) && !isSummaryRow([word])) return false;
    words++;
  }
  return words > 0;
}

/** What a table (a CSV file, a sheet) holds: its lines by header, and the lines that are no parts. */
export interface TableRows {
  rows: RawRow[];
  /** The numbers among the cells, row by row. */
  numbers: RawNumbers[];
  /** How many headers are known names. */
  recognized: number;
  /** Titles above the header and totals lines, as text. */
  skipped: string[];
}

/**
 * Turns a 2-D table (array of rows) into header-keyed rows, finding the header in the first lines.
 * Nothing goes missing on the way: columns with the same name or without one get a name of their own,
 * and a file without a header keeps its first line.
 */
export function tableToRows(table: unknown[][]): TableRows {
  const lines = table.filter((r) => r.some(cellText));
  const first = lines.slice(0, HEADER_LINES);
  let at = -1;
  let bestScore = 0;
  first.forEach((row, i) => {
    if (!row.some((c) => normalizeHeader(cellText(c)))) return;
    // A single word above the table can be a header word too ("Stok", "Liste: Diyot").
    const score = headerRowScore(row) - (row.filter(cellText).length < 2 ? 100 : 0);
    if (at < 0 || score > bestScore) {
      at = i;
      bestScore = score;
    }
  });
  const recognized = at < 0 ? 0 : lines[at]!.filter((c) => normalizeHeader(cellText(c))).length;
  if (at < 0) {
    // No known name. The first line with several cells is the header when it has words and the lines below have numbers.
    const wide = first.findIndex((r) => r.filter(cellText).length > 1);
    const digits = (r: unknown[]) => r.some((c) => /\d/.test(cellText(c)));
    if (wide >= 0 && !digits(first[wide]!) && first.slice(wide + 1).some(digits)) at = wide;
  }
  const header = at < 0 ? [] : lines[at]!;
  const skipped = lines.slice(0, Math.max(at, 0)).map(lineText);
  const body: unknown[][] = [];
  for (const line of lines.slice(at + 1)) {
    if (isTotalsLine(line)) skipped.push(lineText(line));
    else body.push(line);
  }
  const names: Array<string | null> = [];
  const width = body.reduce((n, r) => Math.max(n, r.length), header.length);
  for (let i = 0; i < width; i++) {
    const own = cellText(header[i]);
    if (!own && !body.some((r) => cellText(r[i]))) {
      names.push(null);
      continue;
    }
    const base = own || `Column ${i + 1}`;
    let name = base;
    for (let n = 2; names.includes(name); n++) name = `${base} (${n})`;
    names.push(name);
  }
  const numbers: RawNumbers[] = [];
  const rows = body.map((r) => {
    const o: RawRow = {};
    const n: RawNumbers = {};
    names.forEach((name, i) => {
      if (!name) return;
      const cell = r[i];
      o[name] = cellText(cell);
      if (cell instanceof NumberCell) n[name] = cell.value;
    });
    numbers.push(n);
    return o;
  });
  return { rows, numbers, recognized, skipped };
}
