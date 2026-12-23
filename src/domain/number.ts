/**
 * Number parsing. Different jobs, kept apart on purpose:
 *  - parseQuantity reads SHOP data (order pages, CSV, PDF): "1.000" and "1,000" are a thousand in
 *    every locale, because a component count is almost never fractional and reading 2.500 as 2.5
 *    silently loses stock. Locale independent.
 *  - parseLocaleNumber reads the other numbers in shop data (prices, volts), in any locale's marks.
 *  - parseUserQuantity and parseUserNumber read what the owner TYPES, in the UI locale's own
 *    conventions; userNumberText writes a value into a form so that it reads back exactly.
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

/** Counts from shop data. "3 Adet", "x3", "10 pcs", "1.000" (a thousand), "1.250,50". */
export function parseQuantity(v: unknown): number | null {
  const s = clean(v).replace(/(adet|pcs|pieces|piece|ad\.?|x)$/i, '').replace(/^x/i, '');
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

/**
 * A value typed in a form (volts, watts, a price), read in the UI locale: in Turkish "0,0625" and
 * "1.000" (a thousand). The other mark is a decimal mark when it cannot group thousands ("3.3" from
 * a numeric keypad).
 */
export function parseUserNumber(text: string, locale: string): number | null {
  const { decimal, groups, digits } = conventions(locale);
  const latin = text.replace(/\p{Nd}/gu, (d) => (digits.includes(d) ? String(9 - digits.indexOf(d)) : d)).replace(/\u066b/g, decimal).replace(/\u066c/g, other(decimal));
  const s = clean(latin);
  if (!/^-?[\d.,]*\d$/.test(s)) return null;
  const group = other(decimal);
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

/** What the owner types in a quantity field: a whole number of pieces, or null. */
export function parseUserQuantity(text: string, locale: string): number | null {
  const n = parseUserNumber(text, locale);
  return n !== null && Number.isInteger(n) && n >= 0 ? n : null;
}

/** A stored value as form text, with every digit it has, so saving a form never changes a value nobody touched. */
export function userNumberText(n: number, locale: string): string {
  return new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 20 }).format(n);
}
