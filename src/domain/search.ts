/**
 * Search. Words are compared folded, values by what they say: "4,7 µF" finds 4.7uF and "4.7k" finds
 * 4K7, but not 47k or 14.7k.
 */
import { numberToStore } from './number';

/**
 * Case folds the Turkish way (İ -> i, I -> ı) and then treats ı as i and drops accents, so "direnc",
 * "DİRENÇ" and "Direnç" match each other, and "IRF540" matches "irf540" in every UI language.
 */
export function fold(s: string | null | undefined): string {
  if (!s) return '';
  return String(s)
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

/** Every word of the query must appear in the haystack (already folded). */
export function matchesAll(haystack: string, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return words.every((w) => haystack.includes(w));
}

/** One notation for values in folded text: 4,7 µf is 4.7uf, 10 kω is 10k, 470 ohm is 470r, %5 is 5%. */
function notation(s: string): string {
  if (!/\d/.test(s)) return s;
  return s
    .replace(/[µμ]/g, 'u')
    // A decimal comma, not the comma of a list: "0603,10k" and "1,2,3" stay.
    .replace(/(?<![\d,])(0|[1-9]\d{0,2}),(?=\d{1,3}(?!\d|,\d))/g, '$1.')
    .replace(/(?<!\d ?)%(\d+(?:\.\d+)?)/g, '$1%')
    .replace(/(\d) (?=(?:[pnumk]?(?:[fhvaw]|hz)|[pnumkr]|[km]?(?:ohms?|ω)|%)(?![a-z\d]))/g, '$1')
    .replace(/(\d[km]) ?(?:ohms?|ω)/g, '$1')
    .replace(/(\d) ?(?:ohms?|ω)/g, '$1r');
}

/** The text of a part that a search looks through. Words of two fields never run together. */
export function searchText(fields: string[]): string {
  return notation(fold(fields.join(' \u0001 ')));
}

const POWER: Record<string, number> = { p: -12, n: -9, u: -6, m: -3, '': 0, r: 0, k: 3 };

/** How else the same value is written: 4.7k as 4k7 and 4700r, 100nf as 0.1uf. Patterns for a RegExp. */
function writings(amount: number, prefix: string, unit: string): string[] {
  const power = (p: string) => (p === 'm' && unit === 'hz' ? 6 : POWER[p]!);
  const prefixes = unit === '%' ? [''] : unit ? ['p', 'n', 'u', 'm', '', 'k'] : 'pnu'.includes(prefix) ? ['p', 'n', 'u'] : prefix === 'm' ? ['m'] : ['r', 'k'];
  // Without a unit the value may go on, but not with the digits that make 1k into 1k5.
  const end = (p: string) => (!unit ? '(?!(?!0{1,2}(?!\\d))\\d{1,2}(?!\\d))' : p ? `(?:${unit}|(?![a-z\\d]))` : unit);
  return prefixes.flatMap((p) => {
    const n = Number((amount * 10 ** (power(prefix) - power(p))).toPrecision(12));
    if (p !== prefix && (n < 0.001 || n >= 10_000)) return [];
    const [whole, fraction] = numberToStore(n).split('.');
    if (!fraction) return [`${whole}${p}${end(p)}`];
    const mark = p && fraction.length <= 2 ? [`${whole}${p}${fraction}${unit ? end(p) : '(?!\\d(?!\\d))'}`] : [];
    return [`${whole}\\.${fraction}${p}${end(p)}`, ...mark];
  });
}

/** What a word of the query is looked up as: a value in all its writings, or the text itself. */
function pattern(word: string): string | RegExp {
  // 4.7k, 470r, 100nf, 50v, 1%
  const value = /^(\d+(?:\.\d+)?)([pnumkr]?)([fhvaw]|hz|%|)$/.exec(word);
  // 4k7: the prefix stands where the decimal mark would. Part numbers look like that too (1n60, 78m05).
  const marked = value ? null : /^(\d{1,3})([pnumkr])(\d{1,2})([fh]?)$/.exec(word);
  if (!marked && !(value?.[2] || value?.[3])) return word;
  const all = marked ? [`${word}(?!\\d(?!\\d))`, ...writings(Number(`${marked[1]}.${marked[3]}`), marked[2]!, marked[4]!)] : writings(Number(value![1]), value![2]!, value![3]!);
  // Not as the end of a longer number: 10k is not in 210k, nor 1% in 0.1%. In a part number a reel or
  // a size can stand right before it: RC0603FR-0710KL, CRCW080510K0.
  return new RegExp(`(?:(?<!\\d|\\d\\.)|(?<=(?:^|\\D)(?:0\\d|\\d{4})))(?:${all.join('|')})`);
}

/** Tells for the text of a part (`searchText`) whether every word of the query is in it. */
export function matcher(query: string): (text: string) => boolean {
  const words = notation(fold(query)).split(/\s+/).filter(Boolean).map(pattern);
  return (text) => words.every((w) => (typeof w === 'string' ? text.includes(w) : w.test(text)));
}

/** Edit distances of `a` to every beginning of `b` (the last one is all of it), with transpositions; null past `max`. */
function distances(a: string, b: string, max: number): number[] | null {
  let prevPrev: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prevPrev[j - 2]! + 1);
      cur[j] = v;
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return null;
    prevPrev = prev;
    prev = cur;
  }
  return prev;
}

/** Edit distance with transpositions, bounded: Infinity past `max`. */
export function editDistance(a: string, b: string, max = 4): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return Infinity;
  const d = distances(a, b, max)?.at(-1) ?? Infinity;
  return d > max ? Infinity : d;
}

/** Folded texts; lower is better, Infinity is no match. Exact, prefix, word prefix, substring, then typing errors. */
function score(q: string, c: string): number {
  if (c === q) return 0;
  if (c.startsWith(q)) return 0.1;
  const words = () => c.split(/[\s\-_/]+/);
  if (c.includes(q)) return words().some((w) => w.startsWith(q)) ? 0.3 : 0.5;
  // None in two letters, one in five, two in nine. Every letter that is missing is one, which spares most candidates the rest.
  const max = q.length < 3 ? 0 : q.length < 6 ? 1 : q.length < 10 ? 2 : 3;
  if (!max || bits(letters(q) & ~letters(c)) > max) return Infinity;
  // The query may be the beginning of a longer name: "BC574" of BC547B.
  let slips = Infinity;
  for (const w of new Set([c, ...words()])) slips = Math.min(slips, ...(distances(q, w.slice(0, q.length + max), max) ?? []));
  return slips > max ? Infinity : 2 + slips + Math.abs(c.length - q.length) / 100;
}

/** The characters a text has, one bit each (some share one). */
function letters(s: string): number {
  let set = 0;
  for (let i = 0; i < s.length; i++) set |= 1 << (s.charCodeAt(i) % 31);
  return set;
}

function bits(n: number): number {
  let count = 0;
  for (let rest = n; rest; rest &= rest - 1) count++;
  return count;
}

/** The candidates that the query looks like, the nearest first. */
export function rankCandidates(query: string, candidates: Iterable<string>, limit = 8): string[] {
  const q = fold(query.trim());
  if (!q) return [];
  const seen = new Set<string>();
  const scored: Array<[string, number]> = [];
  for (const c of candidates) {
    if (!c || seen.has(c)) continue;
    seen.add(c);
    const s = score(q, fold(c));
    if (s < Infinity) scored.push([c, s]);
  }
  return scored.sort((a, b) => a[1] - b[1]).slice(0, limit).map(([c]) => c);
}
