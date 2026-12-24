/**
 * Parts from the texts of a printed order, cart or invoice ("print to PDF"). Pure: pdf.ts reads the
 * file. A PDF holds no rows and no columns, only texts and their places, so both are worked out here.
 *  - A line of column names with a count column makes a table. Cells go to columns by the white
 *    space that runs down between them, not by the place of the heading: numbers often stand at the
 *    other end of their column.
 *  - Otherwise every count that says so ("3 Adet", "Adet: 3", "3 REEL") is one part, and its name
 *    stands beside it or above it.
 * Nothing is guessed: a line that looks like a part and gives none goes to `skipped`, and a row that
 * does not agree with the others goes to `unsure`.
 */
import { normalizeHeader, type RawRow } from '../../domain/importCore';
import { parseLocaleNumber, parseWholeQuantity } from '../../domain/number';
import { fold } from '../../domain/search';

/** A text and its place in points: x from the left, y of the base line from the top, h the size of the letters. */
export interface PdfItem {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A link and the area it covers, from its top left corner. */
export interface PdfLink {
  url: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PdfPage {
  items: PdfItem[];
  links: PdfLink[];
}

export interface PdfRows {
  rows: RawRow[];
  mode: 'table' | 'anchor' | 'none';
  links: string[];
  /** Lines that look like a part (they carry a count or a price) but gave no row, as printed. */
  skipped: string[];
  /** Positions in `rows` whose code or count is worth a look. */
  unsure: number[];
}

interface Cell {
  text: string;
  x: number;
  /** The right edge. */
  r: number;
  y: number;
  h: number;
  url: string;
}

interface Line {
  page: number;
  y: number;
  h: number;
  cells: Cell[];
}

// ---------------------------------------------------------------- words

/** Lower case without accents, so a heading in capitals reads the same in every language. */
const plain = (s: string) => fold(s).replace(/\s+/g, ' ').trim();

const words = (list: string) => new Set(list.trim().split(/\s+/));

/** Words that column names are made of (Turkish, English, German), as `plain` writes them. */
const HEADING_WORDS = words(`
  sira no urun stok malzeme hizmet mal kod kodu ad adi isim aciklama aciklamasi tanim tanimi bilgi bilgisi bilgileri cins cinsi adet adedi
  miktar miktari birim fiyat fiyati tutar tutari toplam kdv vergi vergiler vergisi diger oran orani iskonto indirim net brut haric dahil marka
  model uretici tedarikci resim gorsel foto islem durum durumu kilif paket barkod raf satir siparis sip teslim edilen kalan para birimi doviz kur
  item items line part number num code sku product name description desc details qty quantity ordered shipped backordered backorder order unit units
  price amount total subtotal ext extended vat tax rate discount image photo status mfr mfg manufacturer mpn brand package customer reference ref
  uom currency value each cost count pcs pieces
  pos position artikel artikelnummer artikelnr bezeichnung beschreibung menge anzahl stuck stueck einzelpreis gesamtpreis preis gesamt betrag mwst
  rabatt einheit nr hersteller bestellnummer bestellnr
`);
const COUNT_WORD = /\b(?:adet|adedi|miktar|miktari|qty|quantity|menge|anzahl|stuck|stueck)\b/;
const MONEY_WORD = /\b(?:fiyat|fiyati|tutar|tutari|price|preis|einzelpreis|gesamtpreis|betrag|cost|kdv|vat|tax|mwst|iskonto|indirim|discount|rabatt|oran|orani|rate)\b/;

/** How well a column name fits "how many were bought": 0 is best, null is not a count. */
function countRank(name: string): number | null {
  const n = plain(name);
  if (COUNT_WORD.test(n) && !MONEY_WORD.test(n)) return /\b(?:stok|stock|kalan|backorder(?:ed)?)\b/.test(n) ? 3 : /\b(?:siparis|order(?:ed)?|sip)\b/.test(n) ? 0 : 1;
  if (normalizeHeader(name) !== 'quantity' && normalizeHeader(n) !== 'quantity') return null;
  return /stok|stock/.test(n) ? 3 : /amount/.test(n) ? 4 : 2;
}

const isHeadingText = (s: string) => {
  const w = plain(s).split(/[^a-z]+/).filter(Boolean);
  return w.length > 0 && !/\d/.test(s) && w.every((x) => HEADING_WORDS.has(x));
};

const WHOLE = String.raw`(?:\d{1,3}(?:[.,\s]\d{3})+|\d{1,6})(?:[.,]0+)?`;
const UNIT = String.raw`(?:adet|ad\.|pcs\.?|pc\.?|pieces?|stk\.?|stück|st\.)`;
const COUNT_LABEL = String.raw`(?:sipariş\s*adedi|sipariş\s*miktarı|adet|adedi|miktar|miktarı|qty|quantity|menge|anzahl)`;
const CURRENCY = String.raw`(?:tl|try|₺|usd|us\$|\$|eur|€|gbp|£)`;
const AMOUNT = String.raw`${CURRENCY}?\s*\d[\d.,]*(?:\s\d{3}[\d.,]*)*\s*${CURRENCY}?`;
/** Özdisan prints the packaging next to the count; packaging is never a multiplier. */
const PACK = String.raw`(?:reel|tube|tray|bulk|cut\s*tape|tape\s*&\s*box|tape\s*&?|cut|ammo(?:\s*pack)?|kesik\s*bant|makara|tüp)`;
const whole = (body: string) => new RegExp(`^(?:${body})$`, 'iu');

const NUMBER = whole(WHOLE);
/** "3 Adet", "Adet: 3", "x3", "3 pcs", "Miktar 3 Adet". A bare number is not a count by itself. */
const COUNT = whole(`(?:${COUNT_LABEL}\\s*[:.]?\\s*(${WHOLE})(?:\\s*${UNIT})?|[x×]\\s*(${WHOLE})|(${WHOLE})\\s*(?:${UNIT}|[x×]))`);
/** "5 x 3,50 TL", "5 Adet x 3,50 TL" and "3,50 TL x 5". */
const COUNT_TIMES_PRICE = whole(`(${WHOLE})\\s*(?:${UNIT})?\\s*[x×*]\\s*${AMOUNT}(?:\\s*=.*)?|${CURRENCY}?\\s*\\d[\\d.,]*\\s*${CURRENCY}\\s*[x×*]\\s*(${WHOLE})(?:\\s*${UNIT})?`);
/** A count that opens the price line: "1 Birim Fiyat 35,28 TRY", "ADET 2 Birim Fiyat ...". */
const COUNT_THEN_PRICE = new RegExp(`^(?:${COUNT_LABEL}\\s*:?\\s*)?(${WHOLE})\\s+(?:birim\\s*fiyat|unit\\s*price)(?!\\p{L})`, 'iu');
/** "10 TUBE" in one cell, or a name that ends in "15 TAPE&BOX" (the print ran them together). */
const COUNT_THEN_PACK = new RegExp(`^(.*?)\\s*(?<![\\d.,])(${WHOLE})\\s+${PACK}(?:\\s+(?:birim|toplam)(?:\\s*fiyat.*)?)?$`, 'iu');
const PACK_ONLY = whole(PACK);
const ENDS_IN_COUNT = new RegExp(`^(.*\\p{L}.*)\\s(${WHOLE})$`, 'iu');
const COUNT_LABEL_ONLY = whole(`${COUNT_LABEL}\\s*:?`);
const UNIT_ONLY = whole(`(?:${UNIT}|${CURRENCY}|%)`);
const STEPPER = /^[-−–]?\s*(\d{1,6})\s*\+$/;
const PRICE_LABEL = /^(?:birim\s*fiyat|toplam\s*fiyat|unit\s*price|fiyat|price|tutar)(?!\p{L})/iu;
const MONEY = whole(`(?:${CURRENCY}\\s*\\d[\\d.,\\s]*|\\d[\\d.,\\s]*${CURRENCY}|\\d{1,3}(?:[.,\\s]\\d{3})*[.,]\\d{2,5}|%\\s*\\d[\\d.,]*|\\d[\\d.,]*\\s*%)`);
const PRICE_IN_TEXT = new RegExp(`(?:^|\\s)${CURRENCY}?\\s*\\d{1,3}(?:[.,\\s]\\d{3})*[.,]\\d{2,5}\\s*${CURRENCY}?(?=\\s|$)`, 'giu');
const CODE_LABEL = /^(?:ürün kodu|urun kodu|stok kodu|product code|part number|mpn|sku)\s*:?\s*(.*)$/iu;
/** A long number is the shop's own stock code (Robocombo prints it after the name). */
const ORDER_INFO = /^(?:(?:siparis|fatura|kargo takip|irsaliye|musteri|order|invoice) ?(?:no|numarasi|tarihi|kodu|durumu|detayi|number|date|status)\b.*|(?:tarih|date)\s*:.*)$/;
const SHOP_CODE = /^\d{6,14}$/;
const TRAILING_SHOP_CODE = /\s(\d{6,14})$/;
/** Labels and buttons of an order page that are never a product name. */
const BOILERPLATE = /^(?:degerlendir|yorum yap|sepete ekle|incele|kaldir|sil|iade|siparis iade metni.*|iade suresi doldu|musteri numarasi\s*:?|urun kodu\s*:?|stok kodu\s*:?|birim fiyat.*|toplam fiyat.*|fiyat\s*\(kdv|dahil\)|-|•)$/;
/** "Ara Toplam", "KDV (%20)", "Kargo Ücreti: 49,90 TL", "Toplam Adet"; "Kargo Kutusu" is a product. */
const TOTALS = new RegExp(`^(?:(?:ara|genel|net|brut|sepet|siparis|urun(?:ler)?|mal hizmet|vergiler dahil|hesaplanan|odenecek|kdv|sub|grand|order|merchandise|item)[ -]*)*(?:toplam|toplami|total|totals|summe|zwischensumme|gesamtbetrag|kdv|kargo|indirim|odenecek|iskonto|shipping|tax|vat|discount|versand|mwst|rabatt|tutar)(?: (?:tutar|tutari|bedeli|ucreti|adet|adedi|miktar|miktari|fiyat|amount|price|cost|due|kdv|dahil|haric|qty|quantity))*\\s*(?:\\(.*\\))?\\s*:?\\s*(?:-?\\s*${AMOUNT})?$`, 'u');
/** What a browser prints around a page: the date and time, the address, "1/3"; and "Sayfa 1 / 3". */
const FURNITURE = /^(?:\S+\s+\d{1,3}\/\d{1,3}|(?:https?|file):\/\/\S+(?:\s.*)?|\d{1,3}\s*\/\s*\d{1,3}|(?:sayfa|page|seite)\s*:?\s*\d+(?:\s*(?:\/|of|von)\s*\d+)?|\d{1,4}[./-]\d{1,2}[./-]\d{2,4},?\s+\d{1,2}:\d{2}(?:\s.*)?)$/iu;

const isNumeric = (t: string) => NUMBER.test(t) || MONEY.test(t);
const isName = (t: string) => /\p{L}/u.test(t) && !BOILERPLATE.test(plain(t)) && !ORDER_INFO.test(plain(t)) && !isNumeric(t) && !PRICE_LABEL.test(t) && !COUNT_LABEL_ONLY.test(t) && !COUNT.test(t)
  && !PACK_ONLY.test(t) && !UNIT_ONLY.test(t) && !CODE_LABEL.test(t) && !TOTALS.test(plain(t));
const lineText = (l: Line) => l.cells.map((c) => c.text).join(' ');
const cleanName = (s: string) => s.replace(PRICE_IN_TEXT, ' ').replace(/\s+/g, ' ').replace(/^[-–:|\s]+|[-–:|\s]+$/g, '').trim();
const GLUED_AMOUNT = new RegExp(`^(${WHOLE}|\\d[\\d.,]*\\s*${CURRENCY})\\s+(\\d[\\d.,]*\\s*${CURRENCY}(?:\\s+\\d.*)?)$`, 'iu');
const isTotals = (l: Line) => l.cells.some((c) => TOTALS.test(plain(c.text))) || TOTALS.test(plain(lineText(l)));

const median = (v: number[]) => (v.length ? v.slice().sort((a, b) => a - b)[Math.floor(v.length / 2)]! : 0);

// ---------------------------------------------------------------- texts to lines

/** "2.500 1,25 TRY" and "1,25 TRY 3.125,00 TRY" are two columns that a narrow gap made one. */
function withoutGluedAmount(c: Cell): Cell[] {
  const m = GLUED_AMOUNT.exec(c.text);
  // "12 500,00 TL" may be one amount with a space in it.
  if (!m || (/^\d{1,3}$/.test(m[1]!) && /^\d{3}(?!\d)/.test(m[2]!))) return [c];
  const at = c.x + ((c.r - c.x) * (m[1]!.length + 0.5)) / c.text.length;
  return [{ ...c, text: m[1]!, r: at - 0.1 * c.h }, ...withoutGluedAmount({ ...c, text: m[2]!, x: at + 0.1 * c.h })];
}

/** Texts on one base line, left to right. Texts closer than a space belong together; columns stand further apart. */
function linesOf(page: PdfPage, n: number): Line[] {
  const groups: PdfItem[][] = [];
  for (const it of page.items.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
    const g = groups[groups.length - 1];
    if (g && it.y - g[0]!.y <= 0.3 * Math.max(g[0]!.h, it.h)) g.push(it);
    else groups.push([it]);
  }
  return groups.map((g) => {
    const cells: Cell[] = [];
    for (const it of g.sort((a, b) => a.x - b.x)) {
      const last = cells[cells.length - 1];
      const gap = last ? it.x - last.r : Infinity;
      const h = last ? Math.min(last.h, it.h) : it.h;
      if (last && last.text === it.text && Math.abs(last.x - it.x) < 0.1 * h) continue; // printed twice to look bold
      if (last && gap < 0.38 * h) {
        last.text += (gap > 0.09 * h ? ' ' : '') + it.text;
        last.r = Math.max(last.r, it.x + it.w);
      } else cells.push({ text: it.text, x: it.x, r: it.x + it.w, y: it.y, h: it.h, url: '' });
    }
    for (const c of cells) {
      const mid = (c.x + c.r) / 2;
      c.url = page.links.find((l) => mid >= l.x - 1 && mid <= l.x + l.w + 1 && c.y - 0.3 * c.h >= l.y - 2 && c.y - 0.3 * c.h <= l.y + l.h + 2)?.url ?? '';
    }
    return { page: n, y: g[0]!.y, h: median(cells.map((c) => c.h)), cells: cells.flatMap(withoutGluedAmount) };
  });
}

/** The lines of all pages without what the browser printed above and below each page. */
function readable(pages: PdfPage[]): Line[] {
  return pages.flatMap((p, n) => {
    const lines = linesOf(p, n);
    while (lines.length && FURNITURE.test(lineText(lines[0]!))) lines.shift();
    while (lines.length && FURNITURE.test(lineText(lines[lines.length - 1]!))) lines.pop();
    return lines;
  });
}

/**
 * Lines of one column between the counts of two rows: how many of them belong to the upper row. A
 * row's own lines stand close together, so the widest gap is the border. `sure` is false when no
 * gap is wider than the others.
 */
function border(upper: number, ys: number[], lower: number): { take: number; sure: boolean } {
  const at = [upper, ...ys, lower];
  const gaps = at.slice(1).map((y, i) => y - at[i]!);
  const widest = Math.max(...gaps);
  const wide = gaps.flatMap((g, i) => (g >= widest * 0.98 ? [i] : []));
  // With equal gaps the middle one: a count stands in the middle of its row more often than not.
  const take = wide.reduce((best, i) => (Math.abs(i - (gaps.length - 1) / 2) < Math.abs(best - (gaps.length - 1) / 2) ? i : best), wide[0]!);
  return { take, sure: wide.length === 1 };
}

// ---------------------------------------------------------------- tables

interface Column {
  name: string;
  x: number;
  r: number;
}

interface Table {
  columns: Column[];
  /** Where two names were printed as one text; the texts below may be glued at the same places. */
  cuts: number[];
  /** Position of the count in `columns`. */
  count: number;
  lines: Line[];
}

const ROW_NUMBER = /^(?:sira|sira no|no|pos\.?|line)$/;
const MORE_NAMES = new RegExp('^(?:artikelnummer|bezeichnung|menge|anzahl|einzelpreis|gesamtpreis|mal hizmet|(?:qty|quantity) (?:ordered|shipped)|(?:siparis|sip) (?:adedi|miktari)'
  + '|(?:iskonto|kdv|indirim|vergi|vat|tax|discount|extended|ext\\.?|net|birim|unit|toplam|line|mal hizmet) (?:orani|tutari|tutar|fiyat|fiyati|price|amount|total|rate))$');
const isColumnName = (s: string) => !!normalizeHeader(s) || ROW_NUMBER.test(plain(s)) || MORE_NAMES.test(plain(s));

/** Narrow columns print their names a space apart, and the PDF holds one text ("Adet Birim Fiyat"): two names, not one. */
function headingNames(c: Cell): Cell[] {
  const w = c.text.split(' ');
  if (w.length < 2 || isColumnName(c.text)) return [c];
  // The fewest names that the words make up: "KDV Oranı KDV Tutarı" is two, not four.
  const best: Array<number[] | null> = [[]];
  for (let end = 1; end <= w.length; end++) {
    let found: number[] | null = null;
    for (let from = 0; from < end; from++) {
      const before = best[from];
      if (before && (!found || before.length + 1 < found.length) && isColumnName(w.slice(from, end).join(' '))) found = [...before, end];
    }
    best.push(found);
  }
  const ends = best[w.length];
  if (!ends) return [c];
  const place = (k: number) => c.x + ((c.r - c.x) * (w.slice(0, k).join(' ').length + (k ? 0.5 : 0))) / c.text.length;
  return ends.map((end, k) => {
    const from = ends[k - 1] ?? 0;
    return { ...c, text: w.slice(from, end).join(' '), x: place(from), r: end === w.length ? c.r : place(end) - 0.3 * c.h };
  });
}

/** The column names that start at line `i`, also when some of them take two or three lines. */
function headingAt(lines: Line[], i: number): { columns: Column[]; count: number; cuts: number[]; next: number } | null {
  const isHeading = (l: Line) => {
    const known = l.cells.filter((c) => isHeadingText(c.text) || headingNames(c).length > 1).length;
    return known > 0 && known * 3 >= l.cells.length * 2 && !l.cells.some((c) => isNumeric(c.text));
  };
  const first = lines[i]!;
  if (!isHeading(first)) return null;
  let next = i + 1;
  while (next < lines.length && lines[next]!.page === first.page && lines[next]!.y - lines[next - 1]!.y <= 1.9 * first.h && isHeading(lines[next]!)) next++;
  const block = lines.slice(i, next).map((l) => ({ ...l, cells: l.cells.flatMap(headingNames) }));
  const cuts = block.flatMap((l) => l.cells.slice(1).flatMap((c, k) => (lines[i + block.indexOf(l)]!.cells.some((o) => o.x < c.x - 0.1 && o.r > c.x + 0.1) ? [(l.cells[k]!.r + c.x) / 2] : [])));
  const base = block.reduce((a, b) => (b.cells.length > a.cells.length ? b : a));
  const parts: Array<Column & { cells: Cell[] }> = base.cells.map((c) => ({ name: '', x: c.x, r: c.r, cells: [c] }));
  for (const c of block.filter((l) => l !== base).flatMap((l) => l.cells)) {
    const over = parts.filter((p) => c.x < p.r && c.r > p.x);
    if (over.length > 1) continue; // a heading over several columns
    if (over[0]) {
      over[0].cells.push(c);
      over[0].x = Math.min(over[0].x, c.x);
      over[0].r = Math.max(over[0].r, c.r);
    } else parts.push({ name: '', x: c.x, r: c.r, cells: [c] });
  }
  parts.sort((a, b) => a.x - b.x);
  const seen = new Map<string, number>();
  const columns = parts.map((p, k) => {
    const texts = p.cells.sort((a, b) => a.y - b.y).map((c) => c.text);
    const joined = texts.join(' ').trim();
    const name = (normalizeHeader(joined) ? joined : texts.reverse().find((t) => normalizeHeader(t)) ?? joined) || `Column ${k + 1}`;
    const again = (seen.get(name) ?? 0) + 1;
    seen.set(name, again);
    return { name: again > 1 ? `${name} (${again})` : name, x: p.x, r: p.r };
  });
  let count = -1;
  columns.forEach((c, k) => {
    const rank = countRank(c.name);
    if (rank !== null && (count === -1 || rank < countRank(columns[count]!.name)!)) count = k;
  });
  const known = columns.filter((c) => normalizeHeader(c.name) || isHeadingText(c.name)).length;
  return count !== -1 && known >= 2 ? { columns, count, cuts, next } : null;
}

/** Tables with everything below their heading; the same heading on the next page goes on with the same table. */
function tablesOf(lines: Line[]): Table[] {
  const out: Table[] = [];
  for (let i = 0; i < lines.length; ) {
    const head = headingAt(lines, i);
    if (!head) {
      out[out.length - 1]?.lines.push(lines[i]!);
      i++;
      continue;
    }
    const last = out[out.length - 1];
    const same = last && last.columns.length === head.columns.length && last.columns.every((c, k) => c.name === head.columns[k]!.name && Math.abs(c.x - head.columns[k]!.x) < lines[i]!.h);
    if (!same) out.push({ columns: head.columns, count: head.count, cuts: head.cuts, lines: [] });
    i = head.next;
  }
  return out;
}

/** Amounts and units in a cell of their own go to the number before them: "5" "Adet", "10,00" "TL". */
function withUnits(cells: Cell[]): Cell[] {
  const out: Cell[] = [];
  for (const c of cells) {
    const last = out[out.length - 1];
    if (last && UNIT_ONLY.test(c.text) && NUMBER.test(last.text.replace(/[.,]\d+$/, '')) && c.x - last.r < (whole(UNIT).test(c.text) ? 2.5 : 0.9) * c.h) out[out.length - 1] = { ...last, text: `${last.text} ${c.text}`, r: c.r };
    else out.push(c);
  }
  return out;
}

const countText = (t: string) => STEPPER.exec(t)?.[1] ?? t;
const isCount = (t: string) => parseWholeQuantity(countText(t)) !== null;

/**
 * Which column a cell of the table belongs to. The columns of the body are the ranges that texts
 * cover, with white space running down between them; from left to right they are matched with the
 * headings. Null when the body has no such order.
 */
function columnFinder(t: Table): ((c: Cell) => number) | null {
  const rows = t.lines.filter((l) => l.cells.length > 1 && l.cells.some((c) => /\d/.test(c.text)) && !isTotals(l));
  if (!rows.length) return null;
  const em = median(rows.map((l) => l.h)) || 9;
  // Names of several lines often have no text on the line of the count, so they stand alone on theirs.
  const near = (l: Line) => rows.some((r) => r.page === l.page && Math.abs(r.y - l.y) < 4 * em);
  const lone = t.lines.filter((l) => l.cells.length === 1 && isName(l.cells[0]!.text) && !isTotals(l) && near(l));
  const edges = [...rows, ...lone].flatMap((l) => l.cells.flatMap((c) => [{ at: c.x, by: 1 }, { at: c.r, by: -1 }])).sort((a, b) => a.at - b.at || b.by - a.by);
  const rangesOver = (few: number) => {
    const out: Array<{ x: number; r: number }> = [];
    let depth = 0;
    for (const e of edges) {
      const before = depth;
      depth += e.by;
      if (before <= few && depth > few) out.push({ x: e.at, r: e.at });
      else if (before > few && depth <= few) out[out.length - 1]!.r = e.at;
    }
    return out;
  };
  const overlap = (c: { x: number; r: number }, g: { x: number; r: number }) => Math.min(c.r, g.r) - Math.max(c.x, g.x);
  const nearest = (c: Cell, ranges: Array<{ x: number; r: number }>) => ranges.reduce((best, g, k) => (overlap(c, g) > overlap(c, ranges[best]!) ? k : best), 0);
  const clashes = (ranges: Array<{ x: number; r: number }>) => rows.filter((l) => new Set(l.cells.map((c) => nearest(c, ranges))).size < l.cells.length).length;
  // A few texts may stick out over the next column, so the white space is allowed to have some in it.
  let ranges = rangesOver(0);
  for (let few = 1; clashes(ranges) > 0.1 * rows.length && few <= 0.2 * rows.length; few++) {
    const tried = rangesOver(few);
    if (clashes(tried) < clashes(ranges)) ranges = tried;
  }

  const inRange = ranges.map((_, k) => rows.flatMap((l) => l.cells.filter((c) => nearest(c, ranges) === k).map((c) => c.text)));
  const share = (texts: string[], is: (s: string) => boolean) => (texts.length ? texts.filter(is).length / texts.length : 0);
  const misfit = (k: number, h: number) => {
    const texts = inRange[k]!;
    if (h === t.count) return share(texts, (s) => isCount(s) || whole(UNIT).test(s)) < 0.5 ? 60 : 0;
    const name = plain(t.columns[h]!.name);
    if (MONEY_WORD.test(name)) return share(texts, (s) => NUMBER.test(s)) > 0.8 ? 6 : share(texts, isNumeric) < 0.3 ? 20 : 0;
    return 0;
  };
  // Least total distance with the order kept. Two ranges under one heading only when there are more ranges than headings.
  const n = t.columns.length;
  const twice = ranges.length > n ? 12 : 40;
  let row: Array<{ cost: number; path: number[] } | null> = Array.from({ length: n }, () => null);
  ranges.forEach((g, k) => {
    row = t.columns.map((h, j) => {
      const own = Math.max(0, -overlap({ x: h.x, r: h.r }, g)) / em + misfit(k, j);
      if (k === 0) return { cost: own, path: [j] };
      let best: { cost: number; path: number[] } | null = null;
      for (let p = 0; p <= j; p++) {
        const from = row[p];
        const cost = from ? from.cost + own + (p === j ? twice : 0) : Infinity;
        if (from && (!best || cost < best.cost)) best = { cost, path: [...from.path, j] };
      }
      return best;
    });
  });
  const best = row.reduce((a, b) => (b && (!a || b.cost < a.cost) ? b : a), null);
  return best ? (c) => best.path[nearest(c, ranges)]! : null;
}

interface Read {
  rows: RawRow[];
  skipped: string[];
  unsure: Set<number>;
  /** The amounts of each row in reading order, for the check of counts against prices. */
  amounts: string[][];
}

/**
 * Gives every line of one column to one of the rows. `at` are the rows' own places in reading order;
 * null means that a line belongs to none (text above or below the table).
 */
function giveToRows(own: Array<{ page: number; y: number }>, lines: Array<{ page: number; y: number }>, em: number): { row: Array<number | null>; unsure: Set<number> } {
  const row: Array<number | null> = lines.map(() => null);
  const unsure = new Set<number>();
  const pitch = Math.min(...own.slice(1).map((a, i) => (a.page === own[i]!.page ? a.y - own[i]!.y : Infinity)));
  const tails: Array<{ row: number; idx: number[]; down: boolean }> = [];
  let reach = 0; // the widest step seen inside a row
  const between = (page: number, from: number, to: number) => lines.flatMap((l, i) => (l.page === page && l.y > from + 0.3 * em && l.y < to - 0.3 * em ? [i] : []));
  own.forEach((a, k) => {
    lines.forEach((l, i) => {
      if (l.page === a.page && Math.abs(l.y - a.y) <= 0.3 * em) row[i] = k;
    });
    const prev = own[k - 1];
    if (!prev || prev.page !== a.page) tails.push({ row: k, idx: between(a.page, -Infinity, a.y).reverse(), down: false });
    const below = own[k + 1];
    if (!below || below.page !== a.page) {
      tails.push({ row: k, idx: between(a.page, a.y, Infinity), down: true });
      return;
    }
    const idx = between(a.page, a.y, below.y);
    if (!idx.length) return;
    const ys = idx.map((i) => lines[i]!.y);
    const { take, sure } = border(a.y, ys, below.y);
    idx.forEach((i, n) => { row[i] = n < take ? k : k + 1; });
    if (!sure) unsure.add(k).add(k + 1);
    else ys.forEach((y, n) => { reach = Math.max(reach, n < take ? y - (ys[n - 1] ?? a.y) : (ys[n + 1] ?? below.y) - y); });
  });
  // Above the first and below the last row of a page: as far as a row reaches elsewhere in the table.
  const limit = Math.min(reach ? reach * 1.05 : 1.7 * em, pitch * 0.9);
  for (const t of tails) {
    let y = own[t.row]!.y;
    for (const i of t.idx) {
      if (Math.abs(lines[i]!.y - y) > limit) break;
      y = lines[i]!.y;
      row[i] = t.row;
    }
  }
  return { row, unsure };
}

/** Cuts "881 Q71X100Z" in two where the names above it were cut too, when one side is a number. */
function cutAt(cuts: number[], c: Cell): Cell[] {
  const w = c.text.split(' ');
  for (const at of cuts) {
    if (w.length < 2 || c.x >= at || c.r <= at) continue;
    const place = (k: number) => c.x + ((c.r - c.x) * (w.slice(0, k).join(' ').length + 0.5)) / c.text.length;
    let k = 1;
    for (let n = 2; n < w.length; n++) if (Math.abs(place(n) - at) < Math.abs(place(k) - at)) k = n;
    const left = w.slice(0, k).join(' ');
    const right = w.slice(k).join(' ');
    if (Math.abs(place(k) - at) > 1.5 * c.h || !(isNumeric(left) || isNumeric(right))) continue;
    return [{ ...c, text: left, r: at - 0.1 * c.h }, { ...c, text: right, x: at + 0.1 * c.h }].flatMap((p) => cutAt(cuts.filter((o) => o !== at), p));
  }
  return [c];
}

/**
 * "Jumper Kablo 20 cm 250" where a long name reaches the counts: the number at its end is the count
 * when it stands exactly in their column and the line has no other one.
 */
function cutOffCounts(lines: Line[], from: number, to: number): Line[] {
  const inColumn = (c: Cell) => { const mid = (c.x + c.r) / 2; return mid >= from - 0.3 * c.h && mid <= to + 0.3 * c.h; };
  return lines.map((l) => {
    if (l.cells.length < 2 || l.cells.some((c) => inColumn(c) && /\d/.test(c.text) && !/\p{L}{3}/u.test(c.text))) return l;
    return { ...l, cells: l.cells.flatMap((c) => {
      const m = ENDS_IN_COUNT.exec(c.text);
      if (!m) return [c];
      const at = c.r - ((c.r - c.x) * m[2]!.length) / c.text.length;
      const count = { ...c, text: m[2]!, x: at };
      return inColumn(count) && at >= from - 1.2 * c.h ? [{ ...c, text: m[1]!, r: at - 0.3 * c.h }, count] : [c];
    }) };
  });
}

/** Row numbers that the PDF holds in one text with the code beside them: "1 K157Z100", "2 K157Z101". */
function withoutRowNumbers(t: Table): Line[] {
  if (!t.columns.some((c) => ROW_NUMBER.test(plain(c.name)))) return t.lines;
  const numbered = t.lines.flatMap((l) => l.cells.slice(0, 1).flatMap((c) => /^(\d{1,4}) \S/.exec(c.text)?.[1] ?? []));
  const rows = t.lines.filter((l) => l.cells.length > 2 && !isTotals(l)).length;
  if (!numbered.length || numbered.length < 0.9 * rows || numbered.some((n, i) => Number(n) !== i + 1)) return t.lines;
  return t.lines.map((l) => {
    const [first, ...others] = l.cells;
    const m = first && /^(\d{1,4}) (\S.*)$/.exec(first.text);
    if (!m) return l;
    const at = first.x + ((first.r - first.x) * (m[1]!.length + 0.5)) / first.text.length;
    return { ...l, cells: [{ ...first, text: m[1]!, r: at - 0.1 * first.h }, { ...first, text: m[2]!, x: at + 0.1 * first.h }, ...others] };
  });
}

/** "250" on a line of its own and "Adet" under it, on the line of the row: one count. */
function withUnitsBelow(lines: Line[]): Line[] {
  const counts = new Map<Cell, string>();
  const kept = lines.filter((l, i) => {
    const c = l.cells[0];
    const unit = l.cells.length === 1 && c && NUMBER.test(c.text) ? unitBelow(lines, i, c) : undefined;
    if (unit) counts.set(unit, `${c!.text} ${unit.text}`);
    return !unit;
  });
  return counts.size ? kept.map((l) => ({ ...l, cells: l.cells.map((c) => (counts.has(c) ? { ...c, text: counts.get(c)! } : c)) })) : lines;
}

/** A code too long for its column goes on below; one that was broken at a hyphen has no space there. */
const HYPHEN_END = /[^\s][-/_]$/;
const wrappedCode = (texts: string[]) => texts.reduce((code, s) => code + (HYPHEN_END.test(code) ? '' : ' ') + s);

const COUNT_OR_NUMBER = (t: string) => NUMBER.test(t) || COUNT.test(t);

function tableRows(table: Table): Read | null {
  const lines = withUnitsBelow(withoutRowNumbers(table)).map((l) => ({ ...l, cells: l.cells.flatMap((c) => cutAt(table.cuts, c)) }));
  const heading = table.columns[table.count]!;
  const under = lines.filter((l) => !isTotals(l)).flatMap((l) => l.cells.filter((c) => COUNT_OR_NUMBER(c.text) && c.x < heading.r && c.r > heading.x));
  const t = { ...table, lines: under.length ? cutOffCounts(lines, Math.min(...under.map((c) => c.x)), Math.max(...under.map((c) => c.r))) : lines };
  const columnOf = columnFinder(t);
  if (!columnOf) return null;
  const em = median(t.lines.map((l) => l.h)) || 9;
  const skipped: string[] = [];
  const codeColumn = t.columns.findIndex((c) => ['part_code', 'mpn'].includes(normalizeHeader(c.name) ?? ''));
  const byLine = t.lines.map((line) => {
    const cells = withUnits(line.cells.filter((c) => !TOTALS.test(plain(c.text)))).map((cell) => ({ cell, col: columnOf(cell) }));
    return { line, cells, cols: new Set(cells.map((c) => c.col)), totals: cells.length < line.cells.length };
  });
  const counted = (l: (typeof byLine)[number]) => l.cells.some((c) => c.col === t.count && (isCount(c.cell.text) || (l.cols.size > 1 && /\d/.test(c.cell.text))));
  // "Toplam Adet 384" carries a count and is no part: nothing but numbers stand beside its label.
  const body = byLine.filter((l) => !(l.totals && !l.cells.some((c) => c.col !== t.count && /\p{L}{2}/u.test(c.cell.text) && !isNumeric(c.cell.text))));
  const full = body.filter(counted);
  if (!full.length) return null;
  // Columns that rows normally fill on the line of their count; a line that fills them too is a row without a count.
  const often = t.columns.map((_, k) => full.filter((l) => l.cols.has(k)).length / full.length);
  const total = often.reduce((a, v, k) => (k === t.count ? a : a + v), 0);
  const ys = full.map((l) => l.line);
  const pitch = Math.min(...ys.slice(1).map((l, i) => (l.page === ys[i]!.page ? l.y - ys[i]!.y : Infinity)));
  const alone = (l: Line) => ys.every((o) => o.page !== l.page || Math.abs(o.y - l.y) >= 0.9 * Math.min(pitch, 3 * em));
  const looksWhole = (l: (typeof byLine)[number]) => l.cols.size > 1 && total > 0 && [...l.cols].reduce((a, k) => a + (k === t.count ? 0 : often[k]!), 0) / total >= 0.6;
  const own = body.filter((l) => counted(l) || (looksWhole(l) && alone(l.line)));
  const at = own.map((l) => ({ page: l.line.page, y: l.line.y }));
  const unsure = new Set<number>();
  const texts: string[][][] = own.map(() => t.columns.map(() => []));
  const urls = own.map(() => '');
  const given = new Set<Cell>();
  t.columns.forEach((_, k) => {
    const here = body.filter((l) => l.cols.has(k) && (k !== t.count || own.includes(l)));
    const shares = giveToRows(at, here.map((l) => ({ page: l.line.page, y: l.line.y })), em);
    if (k !== t.count) for (const r of shares.unsure) unsure.add(r);
    here.forEach((l, i) => {
      const r = shares.row[i];
      if (r === null || r === undefined) return;
      for (const c of l.cells) {
        if (c.col !== k) continue;
        texts[r]![k]!.push(c.cell.text);
        given.add(c.cell);
        if (c.cell.url && !urls[r]) urls[r] = c.cell.url;
      }
    });
  });
  // A name cut by the end of a page goes on above the first row of the next one.
  body.forEach((l) => {
    if (l.cells.some((c) => given.has(c.cell))) return;
    const before = at.findLastIndex((a) => a.page < l.line.page);
    const firstBelow = at.find((a) => a.page === l.line.page);
    if (before !== -1 && firstBelow && l.line.y < firstBelow.y && at[before]!.page === l.line.page - 1 && l.cells.length === 1 && isName(l.cells[0]!.cell.text)) {
      texts[before]![l.cells[0]!.col]!.push(l.cells[0]!.cell.text);
      unsure.add(before);
    } else if (l.cells.some((c) => c.cell.url && isName(c.cell.text)) || (l.cols.size > 1 && l.cells.some((c) => MONEY.test(c.cell.text)) && l.cells.some((c) => isName(c.cell.text)))) skipped.push(lineText(l.line));
  });
  const codeColumns = t.columns.map((c) => ['part_code', 'mpn'].includes(normalizeHeader(c.name) ?? ''));
  const letters = texts.filter((row) => row.some((c, k) => k !== t.count && c.some((s) => isName(s)))).length;
  if (letters * 2 < own.length) return null; // counts and prices only: the names stand elsewhere
  const rows = texts.map((row, r) => {
    const out: RawRow = {};
    row.forEach((c, k) => {
      if (!c.length) return;
      out[t.columns[k]!.name] = k === t.count ? c.map(countText).join(' ') : codeColumns[k] ? wrappedCode(c) : c.join(' ');
      // Whether the code has a space where it was broken cannot be seen.
      if (codeColumns[k] && c.some((_, i) => i > 0 && !HYPHEN_END.test(c[i - 1]!))) unsure.add(r);
    });
    if (urls[r]) out.Link = urls[r]!;
    if (codeColumn !== -1 && often[codeColumn]! > 0.8 && !row[codeColumn]!.length) unsure.add(r);
    return out;
  });
  return { rows, skipped, unsure, amounts: texts.map((row) => row.flatMap((c, k) => (k === t.count ? [] : c.filter((s) => MONEY.test(s))))) };
}

// ---------------------------------------------------------------- counts that stand by themselves

interface Count {
  text: string;
  /** Position of the line. */
  line: number;
  page: number;
  y: number;
  x: number;
  r: number;
  h: number;
  used: Set<Cell>;
  /** What stood before the count in the same text. */
  rest: string;
}

/** "2.500" with "Adet" on the line below, in a column too narrow for both. */
function unitBelow(lines: Line[], i: number, c: Cell): Cell | undefined {
  return lines.slice(i + 1, i + 4).filter((l) => l.page === lines[i]!.page && l.y - c.y <= 1.8 * c.h).flatMap((l) => l.cells)
    .find((d) => d.x < c.r && d.r > c.x && whole(UNIT).test(d.text));
}

/** Every count on line `i` that says it is one, by a word beside it or by the prices it multiplies. */
function countsOn(lines: Line[], i: number): Count[] {
  const l = lines[i]!;
  const out: Count[] = [];
  const add = (text: string, cells: Cell[], rest = '') =>
    out.push({ text, line: i, page: l.page, y: l.y, x: Math.min(...cells.map((c) => c.x)), r: Math.max(...cells.map((c) => c.r)), h: l.h, used: new Set(cells), rest });
  for (let k = 0; k < l.cells.length; k++) {
    const c = l.cells[k]!;
    const next = l.cells[k + 1];
    const m = COUNT.exec(c.text) ?? COUNT_TIMES_PRICE.exec(c.text) ?? COUNT_THEN_PRICE.exec(c.text);
    const packed = m ? null : COUNT_THEN_PACK.exec(c.text);
    if (m) add((m[1] ?? m[2] ?? m[3])!, [c]);
    else if (packed) add(packed[2]!, [c], packed[1]!.trim());
    else if (COUNT_LABEL_ONLY.test(c.text)) {
      const below = lines.slice(i + 1, i + 4).filter((b) => b.page === l.page && b.y - l.y <= 2.4 * l.h).flatMap((b) => b.cells).find((b) => b.x < c.r && b.r > c.x);
      // An amount far to the right ("Adet:      1.624.875,00") is not the count; that one stands below its label.
      const isNext = !!next && NUMBER.test(countText(next.text)) && !(/[.,]\d{2}$/.test(next.text) && next.x - c.r > 1.5 * c.h);
      const value = isNext ? next : below && NUMBER.test(countText(below.text)) ? below : null;
      if (value) add(countText(value.text), [c, value]);
      if (value && value === next) k++;
    } else if (STEPPER.test(c.text)) add(countText(c.text), [c]);
    else if (next && PACK_ONLY.test(next.text) && ENDS_IN_COUNT.test(c.text)) {
      const [, name, n] = ENDS_IN_COUNT.exec(c.text)!;
      add(n!, [c, next], name);
    }
    else if (NUMBER.test(c.text) && unitBelow(lines, i, c)) add(c.text, [c, unitBelow(lines, i, c)!]);
    else if (NUMBER.test(c.text) && next) {
      const n = parseWholeQuantity(c.text);
      const money = l.cells.slice(k + 1).filter((d) => MONEY.test(d.text)).map((d) => amount(d.text)?.value ?? 0);
      if (PACK_ONLY.test(next.text) || UNIT_ONLY.test(next.text)) add(c.text, [c, next]);
      else if (PRICE_LABEL.test(next.text) && !NUMBER.test(l.cells[k - 1]?.text ?? '')) add(c.text, [c]);
      else if (n && money.length > 1 && money[0]! > 0 && Math.abs(n * money[0]! - money[1]!) <= 0.005 * n + 0.005) add(c.text, [c]);
    }
  }
  return out;
}

/** The value and currency of an amount: "35,28 TRY". */
function amount(s: string): { value: number; unit: string } | null {
  if (s.includes('%')) return null;
  const unit = plain(s).replace(/[\d.,\s-]/g, '').replace(/^(?:₺|try)$/, 'tl').replace('us$', '$').replace('usd', '$').replace('eur', '€');
  const value = parseLocaleNumber(s.replace(/[^\d.,\s]/g, ' ').trim());
  return value === null ? null : { value, unit };
}

/** Pages with cards side by side are read one strip after the other. */
function strips(lines: Line[]): Line[][] {
  const pages = [...new Set(lines.map((l) => l.page))];
  // One column through all pages, then the next: a card may go on at the top of the next page.
  const cut = (cuts: number[]) => [-Infinity, ...cuts].map((from, k) => pages.flatMap((p) => lines.filter((l) => l.page === p).flatMap((l) => {
    const own = l.cells.filter((c) => c.x >= from && c.x < (cuts[k] ?? Infinity));
    return own.length ? [{ ...l, cells: own }] : [];
  })));
  const cuts: number[] = [];
  const counts = lines.map((_, i) => countsOn(lines, i));
  // Cards side by side: counts start at two or more places, each with a name that starts right above it.
  const starts: Array<{ x: number; all: number; named: number }> = [];
  counts.flat().forEach((a) => {
    let at = starts.find((o) => Math.abs(o.x - a.x) < 1.5 * a.h);
    if (!at) starts.push((at = { x: a.x, all: 0, named: 0 }));
    at.all++;
    const above = lines.slice(0, a.line).filter((l) => l.page === a.page && a.y - l.y < 9 * a.h);
    if (above.some((l) => l.cells.some((c) => Math.abs(c.x - a.x) < 0.5 * a.h && isName(c.text)))) at.named++;
  });
  if (starts.length > 1 && starts.every((o) => o.named >= 0.8 * o.all) && Math.min(...starts.map((o) => o.all)) * starts.length * 4 >= counts.flat().length) {
    return cut(starts.map((o) => o.x).sort((a, b) => a - b).slice(1).map((x) => x - 2));
  }
  const shared = counts.filter((c) => c.length > 1);
  if (!shared.length || shared.length * 3 < counts.filter((c) => c.length).length) return [lines];
  const most = shared.reduce((a, b) => (b.length > a.length ? b : a));
  const cells = lines.flatMap((l, i) => (counts.slice(Math.max(0, i - 6), i + 6).some((c) => c.length > 1) ? l.cells : []));
  for (let k = 1; k < most.length; k++) {
    let best = { at: 0, wide: 0 };
    const from = most[k - 1]!.r;
    const to = most[k]!.x;
    let edge = from;
    for (const c of cells.filter((d) => d.r > from && d.x < to + 1).sort((a, b) => a.x - b.x)) {
      if (c.x - edge > best.wide) best = { at: (c.x + edge) / 2, wide: c.x - edge };
      edge = Math.max(edge, c.r);
    }
    if (best.wide) cuts.push(best.at);
  }
  return cuts.length ? cut(cuts) : [lines];
}

interface Card {
  count: Count;
  name: string;
  shopCode: string;
  code: string;
  url: string;
  /** Lines of this card, from `first` up to and without `end`. */
  first: number;
  end: number;
  sure: boolean;
}

/** A name without prices, and the shop's stock code that may follow it. */
function nameAndCode(cells: Cell[]): { name: string; shopCode: string } {
  const texts = cells.map((c) => c.text.trim());
  // The first text decides; what follows is there because it goes on with it ("... - 10" "Adet").
  const joined = texts.filter((t, i) => isName(t) || (i > 0 && !SHOP_CODE.test(t) && !!cells[i]!.url && cells[i]!.url === cells[0]!.url) || (i > 0 && COUNT.test(t))).join(' ');
  const tail = TRAILING_SHOP_CODE.exec(joined);
  return { name: cleanName(tail ? joined.slice(0, tail.index) : joined), shopCode: tail?.[1] ?? texts.find((t) => SHOP_CODE.test(t)) ?? '' };
}

/** Values of "Ürün Kodu:" labels: behind the colon, or the next text below in the same column. */
function labelledCodes(lines: Line[]): Array<{ line: number; y: number; page: number; code: string; cells: Cell[] }> {
  return lines.flatMap((l, i) => l.cells.flatMap((c, k) => {
    const m = CODE_LABEL.exec(c.text);
    if (!m) return [];
    const inline = m[1]!.trim();
    const at = { line: i, y: l.y, page: l.page };
    const below = (n: number, y: number) => {
      for (let p = n + 1; p < lines.length && p <= n + 6 && (lines[p]!.page === lines[n]!.page ? lines[p]!.y - y <= 2.4 * l.h : lines[p]!.page === lines[n]!.page + 1); p++) {
        const v = lines[p]!.cells.find((d) => Math.abs(d.x - c.x) < 0.7 * l.h);
        if (v) return { line: p, cell: v };
      }
      return null;
    };
    /** The value, and the next line of a value that was cut at a hyphen. */
    const whole = (first: { line: number; cell: Cell; text: string }) => {
      const cells = [first.cell];
      let code = first.text;
      for (let last = first; /[-/]$/.test(code); ) {
        const more = below(last.line, last.cell.y);
        if (!more || BOILERPLATE.test(plain(more.cell.text)) || /[\s:]/.test(more.cell.text)) break;
        code += more.cell.text;
        cells.push(more.cell);
        last = { ...more, text: '' };
      }
      return [{ ...at, code, cells }];
    };
    if (inline) return inline === '-' ? [] : whole({ line: i, cell: c, text: inline });
    const v = below(i, l.y);
    if (v) return v.cell.text === '-' || BOILERPLATE.test(plain(v.cell.text)) ? [] : whole({ ...v, text: v.cell.text });
    const next = l.cells[k + 1];
    return next && next.x - c.r < 2 * l.h && next.text !== '-' && !BOILERPLATE.test(plain(next.text)) && !MONEY.test(next.text) ? whole({ line: i, cell: next, text: next.text }) : [];
  }));
}

/** Names in a column of their own beside the counts; null when most counts have nothing beside them. */
function namesBeside(lines: Line[], counts: Count[], notNames: Set<Cell>): Card[] | null {
  const em = median(counts.map((c) => c.h));
  const cells = lines.flatMap((l, i) => l.cells.filter((c) => isName(c.text) && !notNames.has(c)).map((cell) => ({ cell, line: i, page: l.page, y: l.y })));
  const columns: Array<{ x: number; seen: Set<number>; letters: number; linked: number; n: number }> = [];
  counts.forEach((a, k) => {
    for (const c of cells) {
      if (c.page !== a.page || Math.abs(c.y - a.y) > 0.85 * em || (c.cell.r > a.x && c.cell.x < a.r) || a.used.has(c.cell)) continue;
      let col = columns.find((o) => Math.abs(o.x - c.cell.x) < 0.7 * em);
      if (!col) columns.push((col = { x: c.cell.x, seen: new Set(), letters: 0, linked: 0, n: 0 }));
      col.seen.add(k);
      col.letters += c.cell.text.length;
      col.linked += c.cell.url ? 1 : 0;
      col.n++;
    }
  });
  const score = (o: (typeof columns)[number]) => (o.seen.size / counts.length) * (o.letters / o.n + 20 * (o.linked / o.n));
  const col = columns.filter((o) => o.seen.size >= 0.6 * counts.length).sort((a, b) => score(b) - score(a))[0];
  if (!col) return null;
  const mine = cells.filter((c) => Math.abs(c.cell.x - col.x) < 0.7 * em);
  const shares = giveToRows(counts, mine, em);
  const codes = labelledCodes(lines);
  const codeRows = giveToRows(counts, codes, em);
  return counts.map((count, k) => {
    const own = mine.filter((_, i) => shares.row[i] === k);
    // The rest of the line belongs to the name too, when it stands close ("LM358" in bold, then more text).
    const lineCells = own.flatMap((o) => [o.cell, ...lines[o.line]!.cells.filter((c) => c.x > o.cell.x && c.r < count.x && (c.x - o.cell.r < 1.2 * em || SHOP_CODE.test(c.text)))]);
    const { name, shopCode } = nameAndCode([...new Set(lineCells)]);
    const code = codes.find((_, i) => codeRows.row[i] === k)?.code ?? '';
    return { count, name, shopCode, code, url: own.find((o) => o.cell.url)?.cell.url ?? '', first: count.line, end: count.line + 1, sure: !shares.unsure.has(k) && !(codes.length * 2 > counts.length && !code) };
  });
}

/** Names above their counts: the text between one count and the next that looks like the other names. */
function namesAbove(lines: Line[], counts: Count[], notNames: Set<Cell>, pieces: Set<Cell>): Card[] {
  interface Group { cells: Cell[]; first: number; last: number; url: string; x: number; h: number; length: number }
  // The same words in many cards are a button or a state ("Kargoya verildi"), not a name.
  const words = (c: Cell) => plain(c.text).replace(/\d+/g, '#');
  const seen = new Map<string, Set<number>>();
  lines.forEach((l, i) => {
    const k = counts.findIndex((a) => a.line >= i);
    for (const c of l.cells) if (!c.url) seen.set(words(c), (seen.get(words(c)) ?? new Set()).add(k));
  });
  const common = (c: Cell) => !c.url && (seen.get(words(c))?.size ?? 0) > Math.max(2, 0.4 * counts.length);
  const blocks = counts.map((a, k) => {
    const out: Group[] = [];
    for (let i = (counts[k - 1]?.line ?? -1) + 1; i <= a.line; i++) {
      const usable = lines[i]!.cells.filter((c) => !notNames.has(c) && !a.used.has(c) && !(i === a.line && c.x > a.r) && (!!c.url || pieces.has(c) || SHOP_CODE.test(c.text) || (isName(c.text) && !common(c))));
      for (const c of usable) {
        const last = out[out.length - 1];
        const prev = last?.cells[last.cells.length - 1];
        const goesOn = last && prev && (SHOP_CODE.test(c.text)
          || ((last.url === c.url || pieces.has(c)) && ((last.last === i && c.x - prev.r < 1.2 * c.h)
            || (last.last === i - 1 && lines[i]!.page === lines[last.last]!.page && Math.abs(c.x - last.x) < 0.5 * c.h && Math.abs(c.h - last.h) < 0.2 && c.y - prev.y <= 1.75 * c.h))));
        if (goesOn) {
          last.cells.push(c);
          last.last = i;
          last.length += c.text.length;
        } else if (isName(c.text)) out.push({ cells: [c], first: i, last: i, url: c.url, x: c.x, h: c.h, length: c.text.length });
      }
    }
    return out;
  });
  // A linked text first, then one that is not "Satıcı: ..."; of the rest the one nearest to its count.
  const rank = (g: Group) => (g.url ? 2 : 0) + (g.cells[0]!.text.includes(':') ? 0 : 1);
  const best = (list: Group[]) => list.reduce<Group | null>((a, g) => (!a || rank(g) > rank(a) || (rank(g) === rank(a) && (!g.url || g.length >= a.length)) ? g : a), null);
  const picks = blocks.map((b) => best(b));
  const like = (a: Group, b: Group) => Math.abs(a.x - b.x) < 0.7 * b.h && Math.abs(a.h - b.h) < 0.2 && !!a.url === !!b.url;
  const model = picks.map((p) => (p ? picks.filter((o) => o && like(o, p)).length : 0));
  const usual = picks[model.indexOf(Math.max(...model))] ?? null;
  const chosen = picks.map((p, k) => (p && !p.url && usual && !like(p, usual) ? best(blocks[k]!.filter((g) => like(g, usual))) ?? p : p));
  const codes = labelledCodes(lines);
  return counts.map((count, k) => {
    const g = chosen[k] ?? null;
    const first = g?.first ?? count.line;
    const end = counts[k + 1] ? chosen[k + 1]?.first ?? counts[k + 1]!.line : lines.length;
    const { name, shopCode } = nameAndCode(g?.cells ?? []);
    const code = codes.find((c) => c.line >= first && c.line < end)?.code ?? '';
    return { count, name, shopCode, code, url: g?.url ?? '', first, end, sure: !!g && !!usual && (like(g, usual) || counts.length < 3) && !(codes.length * 2 > counts.length && !code) };
  });
}

const bareCounts = (counts: Count[]) => counts.filter((c) => c.used.size === 1 && !c.rest && NUMBER.test([...c.used][0]!.text));

function withCountsCutOff(lines: Line[]): Line[] {
  const counts = lines.flatMap((_, i) => countsOn(lines, i));
  const bare = bareCounts(counts);
  if (bare.length < 2 || bare.length < 0.8 * counts.length) return lines;
  return cutOffCounts(lines, Math.min(...bare.map((c) => c.x)), Math.max(...bare.map((c) => c.r)));
}

/** In a list without column names the counts are bare numbers in one column; a price in two lines hides that it belongs to one. */
function withBareCounts(lines: Line[], counts: Count[]): Count[] {
  const bare = bareCounts(counts);
  if (bare.length < 2 || bare.length < 0.8 * counts.length) return counts;
  const middle = (c: { x: number; r: number }) => (c.x + c.r) / 2;
  const from = Math.min(...bare.map((c) => c.x));
  const to = Math.max(...bare.map((c) => c.r));
  const used = new Set(counts.flatMap((c) => [...c.used]));
  const more = lines.flatMap((l, i) => l.cells
    .filter((c) => !used.has(c) && NUMBER.test(c.text) && middle(c) >= from - 0.5 * c.h && middle(c) <= to + 0.5 * c.h && !isTotals(l))
    .map((c): Count => ({ text: c.text, line: i, page: l.page, y: l.y, x: c.x, r: c.r, h: l.h, used: new Set([c]), rest: '' })));
  return [...counts, ...more].sort((a, b) => a.line - b.line || a.x - b.x);
}

function cardRows(all: Line[]): Read | null {
  const found: Array<{ card: Card; amounts: string[] }> = [];
  const skipped: string[] = [];
  for (const strip of strips(all)) {
    const lines = withCountsCutOff(strip);
    const every = withBareCounts(lines, lines.flatMap((_, i) => countsOn(lines, i)).filter((c, i, list) => !list.slice(0, i).some((o) => [...c.used].some((u) => o.used.has(u)))));
    // "91K Direnç -" and "10 Adet" below it are one name when the same link or a hyphen says so.
    const inName = every.map((c) => {
      const own = [...c.used][0]!;
      const above = lines[c.line - 1]?.cells.find((d) => Math.abs(d.x - own.x) < 0.5 * own.h);
      return !!above && lines[c.line - 1]!.page === c.page && isName(above.text) && (/\s[-–]$/.test(above.text) || (!!own.url && own.url === above.url));
    });
    const counts = inName.filter(Boolean).length * 2 <= every.length ? every.filter((_, i) => !inName[i]) : every;
    const pieces = new Set(every.filter((c) => !counts.includes(c)).flatMap((c) => [...c.used]));
    if (!counts.length) continue;
    const notNames = new Set([...labelledCodes(lines).flatMap((c) => c.cells), ...counts.flatMap((c) => (c.rest ? [] : [...c.used]))]);
    const beside = namesBeside(lines, counts, notNames);
    const cards = beside ?? namesAbove(lines, counts, notNames, pieces);
    const em = median(counts.map((c) => c.h));
    cards.forEach((card, k) => {
      if (card.count.rest) {
        const own = nameAndCode([...card.count.used].map((c) => ({ ...c, text: card.count.rest })));
        if (own.name) Object.assign(card, own, { url: [...card.count.used][0]!.url || card.url });
      }
      const money = beside
        ? lines.filter((l) => l.page === card.count.page && l.y > (counts[k - 1]?.page === l.page ? (counts[k - 1]!.y + card.count.y) / 2 : -Infinity) && l.y < (counts[k + 1]?.page === l.page ? (counts[k + 1]!.y + card.count.y) / 2 : card.count.y + 8 * em)).flatMap((l) => l.cells)
        : lines.slice(card.count.line, card.end).flatMap((l) => l.cells);
      const amounts = money.filter((c) => c.x >= card.count.x || !beside).flatMap((c) => (c.text.match(new RegExp(PRICE_IN_TEXT.source, 'giu')) ?? []).map((s) => s.trim()));
      if (card.name) found.push({ card, amounts });
      else skipped.push(lineText(lines[card.count.line]!));
    });
    skipped.push(...namesWithoutCount(lines, cards, !!beside));
  }
  if (!found.length) return null;
  found.sort((a, b) => a.card.count.page - b.card.count.page || a.card.count.y - b.card.count.y || a.card.count.x - b.card.count.x);
  const unsure = new Set(found.flatMap((f, i) => (f.card.sure && !/^\S+: /.test(f.card.name) ? [] : [i])));
  return {
    rows: found.map(({ card }) => {
      const row: RawRow = { Name: card.name, Quantity: card.count.text };
      if (card.shopCode) row['Shop code'] = card.shopCode;
      if (card.url) row.Link = card.url;
      if (card.code) row.Code = card.code;
      return row;
    }),
    skipped,
    unsure,
    amounts: found.map((f) => f.amounts),
  };
}

/** Texts in the place and size of the cards' names, with a price near them, that belong to no card. */
function namesWithoutCount(lines: Line[], cards: Card[], beside: boolean): string[] {
  const urls = new Set(cards.map((c) => c.url).filter(Boolean));
  const linked = urls.size * 2 >= cards.length;
  const taken = cards.map((c) => `${c.name} ${c.shopCode} ${c.code}`).join('\n');
  const isTaken = (c: Cell) => (linked && c.url ? urls.has(c.url) : taken.includes(c.text));
  const names = lines.flatMap((l) => l.cells.filter((c) => (!linked || c.url) && isName(c.text) && isTaken(c)));
  if (!names.length) return [];
  const x = median(names.map((c) => c.x));
  const h = median(names.map((c) => c.h));
  const host = (u: string) => /^https?:\/\/([^/]+)/.exec(u)?.[1] ?? '';
  const hosts = new Set([...urls].map(host));
  const ends = beside ? Infinity : (cards[cards.length - 1]?.end ?? 0) + 1;
  const out = new Map<string, string>();
  lines.slice(0, ends).forEach((l, i) => {
    if (isTotals(l)) return;
    for (const c of l.cells) {
      if (isTaken(c) || (linked && !(c.url && hosts.has(host(c.url)))) || Math.abs(c.x - x) > 0.7 * h || Math.abs(c.h - h) > 0.2 || !isName(c.text)) continue;
      // A product has a price near it; a link of the page's menu or a line of an address has none.
      const near = lines.slice(i, i + 8).filter((o) => o.page === l.page && o.y - l.y < (linked ? 8 : 0.4) * h && !isTotals(o));
      const key = c.url || `${l.page} ${l.y}`;
      if (near.some((o) => o.cells.some((d) => MONEY.test(d.text) || (linked && PRICE_LABEL.test(d.text))))) out.set(key, `${out.get(key) ?? ''} ${c.text}`.trim());
    }
  });
  return [...out.values()];
}

// ---------------------------------------------------------------- all together

/**
 * Rows whose count does not agree with their prices. Total ÷ (count × unit price) is the same number
 * in every row of an order (1, or 1.2 with the tax); a row that says otherwise was read wrongly or
 * has a price of its own.
 */
function againstPrices(rows: RawRow[], countKey: (r: RawRow) => string, amounts: string[][]): number[] {
  const ratios = rows.map((r, i) => {
    const n = parseWholeQuantity(countKey(r));
    const list = amounts[i]!.map(amount).filter((a) => a !== null);
    const unit = list[0];
    const total = unit && list.slice(1).filter((a) => a.unit === unit.unit).pop();
    return n && unit?.value && total ? total.value / (n * unit.value) : null;
  });
  const known = ratios.filter((r) => r !== null);
  const usual = median(known);
  const agree = known.filter((r) => Math.abs(r / usual - 1) < 0.03).length;
  if (known.length < 3 || agree < 0.6 * rows.length) return [];
  return ratios.flatMap((r, i) => (r !== null && Math.abs(r / usual - 1) >= 0.03 ? [i] : []));
}

/** The parts on the pages of a printed order. */
export function rowsFromPages(pages: PdfPage[]): PdfRows {
  const lines = readable(pages);
  const links = [...new Set(pages.flatMap((p) => p.links.map((l) => l.url)))];
  const out: PdfRows = { rows: [], mode: 'none', links, skipped: [], unsure: [] };
  const take = (read: Read, countKey: (r: RawRow) => string) => {
    for (const i of [...new Set([...read.unsure, ...againstPrices(read.rows, countKey, read.amounts)])].sort((a, b) => a - b)) out.unsure.push(out.rows.length + i);
    out.rows.push(...read.rows);
    out.skipped.push(...read.skipped);
  };
  const tables = tablesOf(lines);
  for (const t of tables) {
    const read = tableRows(t);
    if (read) take(read, (r) => r[t.columns[t.count]!.name] ?? '');
  }
  if (out.rows.length) return { ...out, mode: 'table' };
  const cards = cardRows(lines);
  if (cards) take(cards, (r) => r.Quantity ?? '');
  // Column names with a name or a code among them promise a table. When it could not be read as one, say so.
  const unread = tables.filter((t) => t.columns.some((c) => ['part_code', 'mpn', 'name', 'description'].includes(normalizeHeader(c.name) ?? '')));
  if (unread.length && cards) out.unsure = out.rows.map((_, i) => i);
  else if (unread.length) out.skipped.push(...unread.flatMap((t) => t.lines.filter((l) => !isTotals(l) && l.cells.some((c) => isName(c.text)) && l.cells.some((c) => MONEY.test(c.text))).map(lineText)));
  return cards ? { ...out, mode: 'anchor' } : out;
}
