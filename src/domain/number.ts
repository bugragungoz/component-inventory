/**
 * Number parsing. Different jobs, kept apart on purpose:
 *  - parseQuantity reads SHOP data (order pages, CSV, PDF): "1.000" and "1,000" are a thousand in
 *    every locale, because a component count is almost never fractional and reading 2.500 as 2.5
 *    silently loses stock. Locale independent.
 *  - parseLocaleNumber reads the other numbers in shop data (prices, volts), in any locale's marks.
 *  - parseUserQuantity and parseUserNumber read what the owner TYPES, in the UI locale's own
 *    conventions; userNumberText writes a value into a form so that it reads back exactly.
 *  - storedNumber and numberToStore are for numbers that lie among text (parameters, own columns).
 *  - magnitude tells how large a value such as "4k7" is, for the order of a table.
 * Anything that is not clearly one number is null: skipped and reported, never guessed.
 */

type Mark = '.' | ',';

/**
 * A cell's text without the spaces that group thousands ("12 500") or stand beside a word ("3 adet").
 * The space in "5 10,00" stays: that is a count and the price next to it, not one number.
 */
function clean(v: unknown): string {
  if (v === undefined || v === null) return '';
  return String(v).trim()
    .replace(/(^|[^\d.,])([1-9]\d{0,2}(?:\s\d{3})+)(?!\d)/g, (_m, before: string, n: string) => before + n.replace(/\s/g, ''))
    .replace(/(\d)?\s+(?=(\d)?)/g, (_m, left?: string, right?: string) => (left ?? '') + (left && right ? ' ' : ''));
}

/** Takes out thousands marks that sit between groups of three; null when they sit anywhere else. */
function ungroup(s: string, mark: Mark): string | null {
  const [first, ...rest] = s.split(mark);
  if (!rest.length) return s;
  return /^-?[1-9]\d{0,2}$/.test(first!) && rest.every((g) => /^\d{3}$/.test(g)) ? first! + rest.join('') : null;
}

/** "1.234" and "56" of "1.234,56" as a number; null when the marks do not add up. */
function number(whole: string, group: Mark, fraction: string): number | null {
  const w = ungroup(whole, group);
  if (w === null || !/^-?\d*$/.test(w) || !/^\d*$/.test(fraction) || !/\d/.test(w + fraction)) return null;
  const n = Number(`${w || '0'}${fraction ? `.${fraction}` : ''}`.replace(/^-\./, '-0.'));
  return Number.isFinite(n) ? n : null;
}

const other = (m: Mark): Mark => (m === '.' ? ',' : '.');
const count = (s: string, m: Mark) => s.split(m).length - 1;

/** Prices, voltages, currents: "1,234.56" and "1.234,56"; a mark that comes once is the decimal mark ("0,0725", "1.000" is 1). */
export function parseLocaleNumber(v: unknown): number | null {
  const s = clean(v);
  if (!/^-?[\d.,]*\d$/.test(s)) return null;
  const last: Mark = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
  const both = s.includes('.') && s.includes(',');
  if (!both && count(s, last) !== 1) return number(s, last, '');
  const at = s.lastIndexOf(last);
  return number(s.slice(0, at), other(last), s.slice(at + 1));
}

/** Counts from shop data. "3 Adet", "x3", "10 pcs", "10 Stk", "1.000" (a thousand), "1.250,50". */
export function parseQuantity(v: unknown): number | null {
  const s = clean(v).replace(/(adet|pcs\.?|pc\.?|pieces|piece|ad\.?|stk\.?|stück|stueck|шт\.?|x)$/iu, '').replace(/^x/i, '');
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const mark: Mark = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
  if (!(s.includes('.') && s.includes(','))) {
    const grouped = ungroup(s, mark);
    if (grouped !== null) return Number(grouped);
  }
  const at = s.lastIndexOf(mark);
  return number(s.slice(0, at), other(mark), s.slice(at + 1));
}

/** A shop count that must be a whole number of pieces: the number, or null when it is not one. */
export function parseWholeQuantity(v: unknown): number | null {
  const n = parseQuantity(v);
  return n !== null && Number.isInteger(n) && n >= 0 ? n : null;
}

/** How a locale writes numbers: its decimal mark, whether the other mark groups thousands, its digits. */
function conventions(locale: string): { decimal: Mark; groups: boolean; digits: string } {
  const format = new Intl.NumberFormat(locale);
  const value = (type: string) => format.formatToParts(12345.6).find((p) => p.type === type)?.value;
  const decimal: Mark = value('decimal') === ',' ? ',' : '.';
  return { decimal, groups: value('group') === other(decimal), digits: new Intl.NumberFormat(locale, { useGrouping: false }).format(9876543210) };
}

/** Typed text with Latin digits and without spaces that group, and what its marks mean in the locale. */
function typed(text: string, locale: string): { s: string; decimal: Mark; group: Mark; groups: boolean } {
  const { decimal, groups, digits } = conventions(locale);
  const latin = text.replace(/\p{Nd}/gu, (d) => (digits.includes(d) ? String(9 - digits.indexOf(d)) : d)).replace(/\u066b/g, decimal).replace(/\u066c/g, other(decimal));
  return { s: clean(latin), decimal, group: other(decimal), groups };
}

/**
 * A value typed in a form (volts, watts, a price), read in the UI locale: in Turkish "0,0625" and
 * "1.000" (a thousand). The other mark is a decimal mark when it cannot group thousands ("3.3" from
 * a numeric keypad).
 */
export function parseUserNumber(text: string, locale: string): number | null {
  const { s, decimal, group, groups } = typed(text, locale);
  if (!/^-?[\d.,]*\d$/.test(s)) return null;
  if (s.includes(decimal)) {
    if (count(s, decimal) > 1) return null;
    const at = s.indexOf(decimal);
    return number(s.slice(0, at), group, s.slice(at + 1));
  }
  const grouped = groups ? number(s, group, '') : null;
  if (grouped !== null || !s.includes(group)) return grouped ?? number(s, group, '');
  if (count(s, group) > 1) return null;
  const at = s.indexOf(group);
  return number(s.slice(0, at), group, s.slice(at + 1));
}

/** One mark with three digits behind it ("1.250"): a thousand in one country and one and a quarter in the next. */
export function hasTwoReadings(text: string): boolean {
  return /^-?[1-9]\d{0,2}[.,]\d{3}$/.test(text.trim());
}

/**
 * What the owner types in a quantity field: a whole number of pieces, or null. A count has no
 * decimal mark, not even with zeros behind it: "1,000" on a Turkish screen is a thousand written the
 * other way more often than one piece, so it is refused instead of guessed.
 */
export function parseUserQuantity(text: string, locale: string): number | null {
  const { s, group, groups } = typed(text, locale);
  if (/^\d+$/.test(s)) return Number(s);
  return groups && /^\d[\d.,]*$/.test(s) ? number(s, group, '') : null;
}

/** A stored value as form text, with every digit it has, so saving a form never changes a value nobody touched. */
export function userNumberText(n: number, locale: string): string {
  return new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 20 }).format(n);
}

/** A number kept as text by the app, an older version or a file: "17.5" and "2,5"; null when it is not one number. */
export function storedNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  return typeof v === 'string' ? parseLocaleNumber(v) : null;
}

/** The one notation for a number among text: a decimal point, no thousands marks, every digit. */
export function numberToStore(n: number): string {
  return userNumberText(n, 'en');
}

/** Powers of ten that the letters behind a number stand for. Only m (milli) and M (mega) differ by their case. */
export const PREFIX_POWER: Record<string, number> = { p: -12, n: -9, u: -6, µ: -6, μ: -6, m: -3, '': 0, r: 0, k: 3, M: 6, g: 9 };

/** The size of a value as it is written on a part: "4k7" and "4.7 kΩ" are 4700, "100nF" is 1e-7, "±5%" is 5; null for anything else. */
export function magnitude(v: unknown): number | null {
  const plain = storedNumber(v);
  if (plain !== null) return plain;
  const m = /^±?\s*(\d[\d.,]*)\s?([pnuµμmkgr]?)(\d{0,2})\s?([Ω\u2126]|ohms?|[fhvaw]|hz|%)?$/i.exec(String(v ?? '').trim());
  const n = m && parseLocaleNumber(m[3] ? `${m[1]}.${m[3]}` : m[1]);
  if (!m || n === null) return null;
  // Nobody means millihertz.
  const letter = m[4]?.toLowerCase() === 'hz' ? m[2]!.toUpperCase() : m[2]!;
  return Number((n * 10 ** (PREFIX_POWER[letter] ?? PREFIX_POWER[letter.toLowerCase()]!)).toPrecision(12));
}
