/**
 * Part codes of import lines (ported from import_fixup.js): the code column as it is, else a real
 * manufacturer part number from the line's own column or from a product name. A shop's own stock code
 * is not a part number.
 */

const PLACEHOLDER_RE = /^IMP-\d{4}$/i;
const INTERNAL_STOCK_RE = /^(STK|SKU|OZ|OD|DIS|DEP)[-_]?\d+/i;

export function isPlaceholderPartCode(code: string): boolean {
  return PLACEHOLDER_RE.test(String(code || '').trim());
}

export function looksLikeManufacturerMpn(value: string): boolean {
  const t = String(value || '').trim();
  if (t.length < 4 || t.length > 64) return false;
  if (isPlaceholderPartCode(t)) return false;
  if (INTERNAL_STOCK_RE.test(t)) return false;
  if (/^\d{8,14}$/.test(t)) return false;
  if (!/[A-Z]/i.test(t) || !/\d/.test(t)) return false;
  return /^[A-Z0-9][A-Z0-9\-_./]*$/i.test(t);
}

// Tokens that look like part numbers but are sizes, ranges, values or packages: "0-100V", "4x100mm",
// "2512", "55V", "SOIC-8", "TO220".
const UNIT = '(mm|cm|m|v|vac|vdc|a|ma|ua|w|mw|k|r|ohm|nf|uf|pf|mf|uh|mh|nh|mhz|khz|hz|ghz|mah|ah|ppm|db|c|mr|kr)';
const PACKAGE = '(to|sot|so|sop|soic|tssop|ssop|msop|qfn|dfn|qfp|tqfp|lqfp|dip|pdip|sod|sma|smb|smc|do)';
const NOT_A_PART = new RegExp(`^(?:[\\d.,x\\-/]+${UNIT}?|${PACKAGE}[-\\d]*\\d)$`, 'i');

/** The most likely manufacturer part number in free text (the longest plausible token). */
export function extractMpnFromText(text: string | null | undefined): string | null {
  const raw = String(text || '');
  if (!raw.trim()) return null;
  const candidates: string[] = [];
  for (const tok of raw.split(/[\s,;|]+/)) {
    const clean = tok.replace(/^["'(]+|["'),.:]+$/g, '');
    if (looksLikeManufacturerMpn(clean) && !NOT_A_PART.test(clean)) candidates.push(clean.toUpperCase());
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.length - a.length);
  return candidates[0]!;
}

/** What a list writes where it has no code. Taken for one, all such lines would become one part. */
const NO_CODE_RE = /^(?:[-./?_*\u2013\u2014]+|n\/?a|none|null|yok)$/i;

/** The code of a line and the field it came from; null when the line has none. */
export function resolvePartCode(row: Partial<Record<'part_code' | 'mpn' | 'description' | 'notes', string>>): { code: string; from: 'part_code' | 'mpn' | 'description' | 'notes' } | null {
  const cell = (v: string | undefined) => (NO_CODE_RE.test((v ?? '').trim()) ? '' : (v ?? '').trim());
  const code = cell(row.part_code);
  // The owner's own code stays, whatever it looks like: the maker's number instead made a second part of it.
  if (code) return { code, from: 'part_code' };
  const mpn = cell(row.mpn);
  if (looksLikeManufacturerMpn(mpn) && !NOT_A_PART.test(mpn)) return { code: mpn, from: 'mpn' };
  for (const from of ['description', 'notes'] as const) {
    const found = extractMpnFromText(row[from]);
    if (found) return { code: found, from };
  }
  return mpn ? { code: mpn, from: 'mpn' } : null;
}
