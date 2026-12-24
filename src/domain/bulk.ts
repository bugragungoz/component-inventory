/**
 * Bulk auto-categorize: suggestions only, the owner picks which to apply. Ported from the old
 * app's bulk_categorize.js with its hard-won rules kept:
 *  - the current category, subcategory and notes are never read (a wrong category would keep
 *    confirming itself);
 *  - "this looks misfiled" needs strong evidence (the part number);
 *  - only the same code or the same manufacturer number makes a duplicate, never a code that starts alike.
 */
import { categorizeByDescription, lookupCanonical } from './classify/datasheetDb';
import { isVariantOf } from './classify/suffix';
import type { PartHint } from './classify/types';
import { partKey } from './kicad';
import { isCanonicalCategory, normalizeCategory, UNCATEGORIZED } from './taxonomy';

export interface BulkPart {
  id: number;
  part_code: string;
  category: string;
  subcategory: string;
  description: string;
  manufacturer: string;
  package: string;
  notes: string;
  datasheet_url: string;
  quantity: number;
  mpn?: string;
  location?: string;
  resistance?: string;
  tolerance?: string;
  voltage_max?: number | null;
  current_max?: number | null;
  power_rating?: number | null;
}

/** What the bundled library answered for a code. It may be a longer code that only starts alike. */
export type LibraryHint = PartHint & { part_code: string };

export type Confidence = 'high' | 'medium' | 'low';
export type Source = 'library' | 'part-code' | 'description' | 'heuristic';
type Fillable = 'category' | 'subcategory' | 'package' | 'manufacturer' | 'description' | 'datasheet_url';

export type Suggestion =
  | { kind: 'categorize'; part: BulkPart; category: string; subcategory: string; source: Source; confidence: Confidence; misfiled: boolean }
  | { kind: 'normalize'; part: BulkPart; category: string; confidence: 'high' }
  | { kind: 'enrich'; part: BulkPart; patch: Partial<Record<Fillable, string>>; confidence: Confidence }
  | { kind: 'merge'; canonical: string; members: BulkPart[]; total: number; confidence: 'high' | 'medium' };

const isUncategorized = (c: string) => !c || c === UNCATEGORIZED;

export function isWeakDatasheetUrl(url: string | null | undefined): boolean {
  const u = String(url ?? '').toLowerCase().trim();
  if (!u) return true;
  if (u.includes('google.com/search') || u.includes('duckduckgo.com')) return true;
  return u.includes('?q=') && !u.includes('.pdf');
}

export function normaliseSimple(s: string | null | undefined): string {
  return String(s ?? '').toUpperCase().replace(/[\s\-_.]/g, '');
}

/** ICs and Microcontrollers are two right drawers for the same chip. */
function sameCategory(a: string, b: string): boolean {
  const drawer = (c: string) => (c === 'Microcontrollers' ? 'ICs' : c);
  return drawer(normalizeCategory(a)) === drawer(normalizeCategory(b));
}

export function categoryConsistent(part: Pick<BulkPart, 'category'>, hit: PartHint | null | undefined): boolean {
  if (!hit?.category) return false;
  return isUncategorized(part.category) || sameCategory(part.category, hit.category);
}

/** How a library answer belongs to a code: the same part, the same type with another ending, or not at all. */
export function libraryMatch(partCode: string, hint: LibraryHint | null | undefined): 'exact' | 'variant' | null {
  if (!hint) return null;
  const bare = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const names = [hint.part_code, hint.mpn ?? ''].filter(Boolean);
  if (names.some((n) => bare(n) === bare(partCode))) return 'exact';
  const code = normaliseSimple(partCode);
  return names.some((n) => isVariantOf(code, normaliseSimple(n))) ? 'variant' : null;
}

interface Verdict { category: string; subcategory: string; confidence: Confidence; source: Source }

/** The part number first, then the words. Words that say "module" win over the chip on it. */
function judge(part: Pick<BulkPart, 'part_code' | 'description' | 'package'>, hint?: LibraryHint | null): Verdict | null {
  const words = categorizeByDescription([part.part_code, part.description, part.package].filter(Boolean).join(' '));
  const match = libraryMatch(part.part_code, hint);
  const built = lookupCanonical(part.part_code);
  const candidates: Array<[PartHint | null | undefined, Source, boolean]> = [
    [match === 'exact' ? hint : null, 'library', true],
    [built?.data, 'part-code', built?.match !== 'pattern'],
    [match === 'variant' ? hint : null, 'library', false],
  ];
  const known = candidates.find(([data]) => data?.category);
  if (!known) return words && { ...words, confidence: 'medium', source: categorizeByDescription(part.description) ? 'description' : 'heuristic' };
  const [data, source, exact] = known;
  const category = normalizeCategory(data!.category);
  // The library and the built-in list file a part differently: likely, not sure.
  if (match === 'exact' && built?.data.category && !sameCategory(built.data.category, category)) return { category, subcategory: data!.subcategory ?? '', confidence: 'medium', source };
  if (words && !sameCategory(words.category, category)) {
    if (words.category === 'Modules') return { ...words, confidence: 'medium', source: 'description' };
    if (!exact) return { category, subcategory: data!.subcategory ?? '', confidence: 'medium', source };
  }
  const second = [built?.data, words].find((x) => x?.subcategory && x.category === category);
  return { category, subcategory: data!.subcategory || second?.subcategory || '', confidence: 'high', source };
}

/** What a part is by its number and its words. Never reads the current category. */
export function heuristicClassify(part: BulkPart): { category: string; subcategory: string; confidence: Confidence; partCodeBased: boolean } | null {
  const v = judge(part);
  return v && { category: v.category, subcategory: v.subcategory, confidence: v.confidence, partCodeBased: v.source === 'part-code' };
}

/** New or better category for parts that are uncategorized, or misfiled on strong evidence. */
export function categorizeSuggestions(parts: BulkPart[], library: Array<LibraryHint | null> = []): Suggestion[] {
  const out: Suggestion[] = [];
  parts.forEach((part, i) => {
    const v = judge(part, library[i]);
    if (!v) return;
    const { confidence, source } = v;
    const suggest = (category: string, subcategory: string, misfiled: boolean) => out.push({ kind: 'categorize', part, category, subcategory, source, confidence, misfiled });
    if (isUncategorized(part.category)) {
      suggest(v.category, v.subcategory, false);
      return;
    }
    // Already filed: only on strong evidence from the part number.
    if (confidence !== 'high') return;
    const current = normalizeCategory(part.category);
    if (v.category === current) {
      if (v.subcategory && !part.subcategory.trim()) suggest(current, v.subcategory, false);
      return;
    }
    // Shops and owners name a board after its chip, so a chip number in Modules is no mistake.
    if (current === 'Modules' || sameCategory(current, v.category)) return;
    suggest(v.category, v.subcategory, true);
  });
  return out;
}

/**
 * Category spellings that mean a canonical one ("Diode", "diyot" -> Diodes). `stored` finds the
 * stored name; the screen passes the one that knows the labels of every language.
 */
export function normalizeSuggestions(parts: BulkPart[], stored: (name: string) => string = normalizeCategory): Suggestion[] {
  const out: Suggestion[] = [];
  for (const part of parts) {
    if (isUncategorized(part.category)) continue;
    const canon = stored(part.category);
    if (canon !== part.category && isCanonicalCategory(canon)) out.push({ kind: 'normalize', part, category: canon, confidence: 'high' });
  }
  return out;
}

/** The same package under another name: TO-92 and TO-92-3, SOIC-8 and SOP-8, DIP-8 and PDIP-8. */
function samePackage(a: string, b: string): boolean {
  const [x, y] = [a, b].map((s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^SO(IC|P)?(?=\d)/, 'SO').replace(/^[PC]DIP/, 'DIP')) as [string, string];
  return x.startsWith(y) || y.startsWith(x);
}

/** Empty fields (and search-page datasheet links) the library or the built-in list knows. */
export function enrichSuggestions(parts: BulkPart[], library: Array<LibraryHint | null> = []): Suggestion[] {
  const out: Suggestion[] = [];
  parts.forEach((part, i) => {
    const match = libraryMatch(part.part_code, library[i]);
    const built = lookupCanonical(part.part_code);
    const sources: Array<[PartHint, boolean]> = [];
    if (built?.match === 'exact') sources.push([built.data, true]);
    if (match === 'exact') sources.push([library[i]!, true]);
    if (built?.match === 'variant') sources.push([built.data, false]);
    // Another ending is often another maker and another package.
    if (match === 'variant') sources.push([{ ...library[i]!, package: '', manufacturer: '' }, false]);
    // A board that carries the name of its chip has neither its package nor its datasheet.
    const words = categorizeByDescription([part.part_code, part.description].join(' '));
    if (words?.category === 'Modules') return;
    const patch: Partial<Record<Fillable, string>> = {};
    let sure = true;
    for (const [known, exact] of sources) {
      if (!categoryConsistent(part, known)) continue;
      const fromLibrary = known !== built?.data;
      const own = part.package.trim();
      const fill = (key: Fillable, value: string | undefined) => {
        if (!value || patch[key]) return;
        patch[key] = value;
        // The library has one maker's version of a number that others sell in another package.
        const kindOnly = key === 'category' || key === 'subcategory';
        sure &&= exact && (!fromLibrary || kindOnly || (own !== '' && key !== 'manufacturer'));
      };
      const packageNow = own || patch.package;
      const otherVersion = fromLibrary && !!packageNow && !!library[i]!.package && !samePackage(packageNow, library[i]!.package!);
      if (!otherVersion && isWeakDatasheetUrl(part.datasheet_url)) fill('datasheet_url', known.datasheet_url);
      for (const key of ['description', 'manufacturer', 'package'] as const) if (!otherVersion && !part[key].trim()) fill(key, known[key]);
      if (isUncategorized(part.category)) fill('category', normalizeCategory(known.category));
      if (!part.subcategory.trim() && (isUncategorized(part.category) ? patch.category : normalizeCategory(part.category)) === normalizeCategory(known.category)) fill('subcategory', known.subcategory);
    }
    if (Object.keys(patch).length) out.push({ kind: 'enrich', part, patch, confidence: sure ? 'high' : 'medium' });
  });
  return out;
}

/** The code without case and separators. A gap between two digits stays: "KF301 2P" is no "KF3012P". */
const codeKey = (p: BulkPart) => {
  const code = p.part_code.trim().replace(/(\d)[\s\-_]+(?=\d)/g, '$1~');
  // The case counts in a bare value: 1m is not 1M.
  return partKey(code, /\dm$/i.test(code) ? 'Ω' : '');
};

function numberKey(p: BulkPart): string {
  const key = (p.mpn ?? '').toUpperCase().replace(/[\s\-_]/g, '');
  return key.length > 3 && /\d/.test(key) ? key : '';
}

/** Two details that are both known and differ make two parts: 10K in 0603 and 10K in 0805, 100uF for 16 V and for 50 V. */
function mayBeSame(a: BulkPart, b: BulkPart): boolean {
  if ((['voltage_max', 'current_max', 'power_rating'] as const).some((k) => a[k] != null && b[k] != null && a[k] !== b[k])) return false;
  if (!isUncategorized(a.category) && !isUncategorized(b.category) && !sameCategory(a.category, b.category)) return false;
  return (['package', 'resistance', 'tolerance'] as const).every((k) => !a[k]?.trim() || !b[k]?.trim() || normaliseDetail(a[k]!) === normaliseDetail(b[k]!));
}
const normaliseDetail = (s: string) => partKey(s, 'Ω');

/** The same part entered twice: the same code but for case and separators, or the same manufacturer number. */
export function mergeSuggestions(parts: BulkPart[]): Suggestion[] {
  const out: Suggestion[] = [];
  const taken = new Set<number>();
  for (const [keyOf, confidence] of [[codeKey, 'high'], [numberKey, 'medium']] as const) {
    const groups = new Map<string, BulkPart[][]>();
    for (const part of parts) {
      const key = taken.has(part.id) ? '' : keyOf(part);
      if (!key) continue;
      const same = groups.get(key) ?? [];
      const group = same.find((g) => g.every((m) => mayBeSame(m, part)));
      if (group) group.push(part);
      else same.push([part]);
      groups.set(key, same);
    }
    for (const members of [...groups.values()].flat()) {
      if (members.length < 2) continue;
      members.sort((a, b) => b.quantity - a.quantity || a.id - b.id);
      for (const m of members) taken.add(m.id);
      out.push({ kind: 'merge', canonical: members[0]!.part_code, members, total: members.reduce((a, m) => a + m.quantity, 0), confidence });
    }
  }
  return out;
}

export function allSuggestions(parts: BulkPart[], library: Array<LibraryHint | null> = [], stored?: (name: string) => string): Suggestion[] {
  return [...mergeSuggestions(parts), ...normalizeSuggestions(parts, stored), ...categorizeSuggestions(parts, library), ...enrichSuggestions(parts, library)];
}
