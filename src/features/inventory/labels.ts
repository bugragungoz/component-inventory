/** What the screen shows for stored values: labels for English names and codes, numbers in the notation of the language. */
import type { AppError } from '../../api/invoke';
import { ATTRIBUTE_FIELDS, optionLabelKey } from '../../domain/attributes';
import { storedNumber } from '../../domain/number';
import { fold } from '../../domain/search';
import { allSubcategoryNames, CANONICAL_CATEGORIES, categoryLabelKey, isCanonicalCategory, normalizeCategory, subcategoriesFor, subcategoryLabelKey } from '../../domain/taxonomy';
import { formatList, formatValue, has, inEveryLanguage, locale, t } from '../../i18n';

/** Looks a label up once per name and language: sorting and searching ask for every part. */
function remembered(find: (name: string) => string): (name: string) => string {
  const labels = new Map<string, string>();
  let language = '';
  return (name) => {
    if (language !== locale.value) labels.clear();
    language = locale.value;
    let label = labels.get(name);
    if (label === undefined) labels.set(name, (label = find(name)));
    return label;
  };
}

export const categoryLabel = remembered((name) => {
  const key = categoryLabelKey(name);
  return key ? t(key) : name;
});

export const subcategoryLabel = remembered((name) => {
  const key = subcategoryLabelKey(name);
  return key ? t(key) : name;
});

/** Folded labels of `names` in every language, each with the stored name. The first name wins. */
function byLabel(names: string[], prefix: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const name of names) if (!map.has(fold(name))) map.set(fold(name), name);
  for (const name of names) {
    for (const label of inEveryLanguage(`${prefix}.${name}`)) if (!map.has(fold(label))) map.set(fold(label), name);
  }
  return map;
}

let categories: Map<string, string> | null = null;
const subcategories = new Map<string, Map<string, string>>();

/**
 * The stored (English) name for a category as the owner types it or a file has it: a label in any of
 * the app's languages, a usual other name, or a category of the owner's, which stays as it is.
 */
export function storedCategory(text: string): string {
  const known = normalizeCategory(text);
  if (isCanonicalCategory(known)) return known;
  categories ??= byLabel(CANONICAL_CATEGORIES, 'category');
  return categories.get(fold(known)) ?? known;
}

/** The same for a subcategory. The ones of `category` go first, because some labels stand for two. */
export function storedSubcategory(text: string, category = ''): string {
  const name = text.trim();
  if (!name) return '';
  for (const scope of [category, '']) {
    let map = subcategories.get(scope);
    if (!map) subcategories.set(scope, (map = byLabel(scope ? subcategoriesFor(scope, [], 'en') : allSubcategoryNames(), 'subcategory')));
    const hit = map.get(fold(name));
    if (hit) return hit;
  }
  return name;
}

export function fieldLabel(key: string): string {
  return has(`field.${key}`) ? t(`field.${key}`) : key;
}

/** A choice of a parameter ("Red"); choices that are names (NPN, I2C) have no text of their own. */
export function optionLabel(option: string): string {
  const key = optionLabelKey(option);
  return has(key) ? t(key) : option;
}

export function attrLabel(key: string): string {
  if (has(`attr.${key}`)) return t(`attr.${key}`);
  return ATTRIBUTE_FIELDS[key]?.label ?? key;
}

export function isNumberParameter(key: string): boolean {
  return ATTRIBUTE_FIELDS[key]?.type === 'number';
}

/** A parameter or a value in a column of the owner, which are stored as text also when they are numbers. */
export function valueText(v: unknown, isNumber: boolean): string {
  const n = isNumber ? storedNumber(v) : null;
  if (n !== null) return formatValue(n);
  return typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '');
}

/** The first codes of a list of parts, and how many more there are. */
export function codesOf(parts: Array<{ part_code: string }>, max = 3): string {
  const codes = parts.slice(0, parts.length > max + 1 ? max : parts.length).map((c) => c.part_code);
  return formatList(parts.length > codes.length ? [...codes, t('common.more', { count: parts.length - codes.length })] : codes);
}

export function reasonLabel(reason: string): string {
  return has(`movement.${reason}`) ? t(`movement.${reason}`) : reason;
}

export function errorMessage(e: unknown): string {
  const code = (e as AppError)?.code;
  if (code && has(`errors.${code}`)) return t(`errors.${code}`);
  return t('errors.generic');
}
