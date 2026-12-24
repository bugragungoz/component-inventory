/**
 * The inventory in memory. The table, the sidebar and the status bar all derive from
 * `components`; mutations patch it in place instead of reloading everything, so the table keeps
 * its scroll position. Search, filters and sort are computed signals.
 */
import { batch, computed, signal } from '@preact/signals';
import { api } from '../api/commands';
import type { Component, CustomColumn, UsageSummary } from '../api/types';
import { ATTRIBUTE_FIELDS } from '../domain/attributes';
import { magnitude, numberToStore } from '../domain/number';
import { fold, matcher, rankCandidates, searchText } from '../domain/search';
import { UNCATEGORIZED } from '../domain/taxonomy';
import { categoryLabel, subcategoryLabel } from '../features/inventory/labels';
import { compareText, locale } from '../i18n';
import { settings } from './settings';
import { detailId } from './ui';

export const components = signal<Component[]>([]);
export const usage = signal<Map<number, UsageSummary>>(new Map());
export const customColumns = signal<CustomColumn[]>([]);
export const loaded = signal(false);

export const search = signal('');
export const filterCategory = signal<string | null>(null);
export const filterSubcategory = signal<string | null>(null);
export const filterLocation = signal<string | null>(null);
export const lowStockOnly = signal(false);
export const selection = signal<Set<number>>(new Set());

export type SortDir = 'asc' | 'desc';
export const sort = signal<{ column: string; direction: SortDir }>({ column: 'part_code', direction: 'asc' });

export function categoryOf(c: Component): string {
  return c.category || UNCATEGORIZED;
}

/** The folded code of a part and one text with everything that the screen shows of it. */
interface Searchable {
  code: string;
  text: string;
}

const measured = (n: number | null, unit: string) => (n === null ? '' : `${numberToStore(n)}${unit}`);

/** Read once per part and language. A change makes a new object of a part, so only that one is read again. */
let texts = new WeakMap<Component, Searchable>();
let textsIn = '';

function searchable(c: Component): Searchable {
  if (textsIn !== locale.value) texts = new WeakMap();
  textsIn = locale.value;
  let s = texts.get(c);
  if (!s) {
    const category = categoryOf(c);
    s = {
      code: fold(c.part_code),
      text: searchText([
        c.part_code, c.description, c.manufacturer, c.mpn, c.package, category, categoryLabel(category), c.subcategory, subcategoryLabel(c.subcategory),
        c.location, c.notes, c.preferred_supplier, c.resistance, c.tolerance,
        measured(c.power_rating, 'W'), measured(c.voltage_max, 'V'), measured(c.current_max, 'A'),
        ...Object.entries(c.attributes).map(([k, v]) => `${v ?? ''}${ATTRIBUTE_FIELDS[k]?.unit ?? ''}`), ...Object.values(c.custom_fields).map(String),
      ]),
    };
    texts.set(c, s);
  }
  return s;
}

/** What a column shows of a part, for the order of the table: a number, a text, or '' when there is nothing. */
function sortKey(column: string): (c: Component) => number | string {
  const own = customColumns.value.find((cc) => cc.col_key === column);
  const text = (v: unknown) => String(v ?? '');
  const size = (v: unknown) => magnitude(v) ?? text(v);
  if (own) return (c) => (own.col_type === 'number' ? size : text)(c.custom_fields[column]);
  if (column.startsWith('attr:')) return (c) => size(c.attributes[column.slice(5)]);
  if (column === 'category') return (c) => categoryLabel(categoryOf(c));
  if (column === 'subcategory') return (c) => c.subcategory && subcategoryLabel(c.subcategory);
  if (column === 'resistance' || column === 'tolerance') return (c) => size(c[column]);
  return (c) => {
    const v = (c as unknown as Record<string, unknown>)[column];
    return typeof v === 'number' ? v : text(v);
  };
}

/** Numbers by size, then words by the language, then the parts without a value, which stay at the end in both directions. */
const sorted = computed(() => {
  const { column, direction } = sort.value;
  const key = sortKey(column);
  const sign = direction === 'asc' ? 1 : -1;
  return components.value
    .map((c) => ({ c, k: key(c) }))
    .sort((a, b) => {
      if ((a.k === '') !== (b.k === '')) return a.k === '' ? 1 : -1;
      const r = typeof a.k === 'string' && typeof b.k === 'string' ? compareText(a.k, b.k) : typeof a.k === 'string' ? 1 : typeof b.k === 'string' ? -1 : a.k - b.k;
      return r * sign || compareText(a.c.part_code, b.c.part_code);
    })
    .map(({ c }) => c);
});

export const lowStockThreshold = computed(() => settings.value?.low_stock_threshold ?? 1);

export function isLowStock(c: Component): boolean {
  return c.quantity <= lowStockThreshold.value;
}

/** How a part fits the searched text: 0 it is the code, 1 the code starts with it, 2 every word is in the part, null not at all. */
function searching(query: string): (c: Component) => 0 | 1 | 2 | null {
  const start = fold(query.trim());
  const found = matcher(query);
  return (c) => {
    const { code, text } = searchable(c);
    if (code.startsWith(start)) return code === start ? 0 : 1;
    return found(text) ? 2 : null;
  };
}

/** The parts that the filters leave and the search finds. The code itself comes first, then the codes that start with the text. */
export const filtered = computed(() => {
  const q = search.value.trim();
  const cat = filterCategory.value;
  const sub = filterSubcategory.value;
  const loc = filterLocation.value;
  const low = lowStockOnly.value;
  if (!q && cat === null && loc === null && !low) return sorted.value;
  const kept = sorted.value.filter((c) => {
    if (cat !== null && categoryOf(c) !== cat) return false;
    if (sub !== null && c.subcategory !== sub) return false;
    if (loc !== null && c.location.trim() !== loc) return false;
    return !low || isLowStock(c);
  });
  if (!q) return kept;
  const fits = searching(q);
  const groups: [Component[], Component[], Component[]] = [[], [], []];
  for (const c of kept) {
    const group = fits(c);
    if (group !== null) groups[group].push(c);
  }
  return groups.flat();
});

/** Ticked parts that the current search or filter leaves out. Actions on the selection take them too, so the owner is told. */
export const selectedElsewhere = computed<Component[]>(() => {
  const ids = selection.value;
  if (!ids.size) return [];
  const here = new Set(filtered.value.map((c) => c.id));
  return components.value.filter((c) => ids.has(c.id) && !here.has(c.id));
});

/** The searched text is right, a filter hides the part. Only asked when the table is empty. */
export const foundWithoutFilters = computed(() => {
  const fits = searching(search.value);
  return components.value.some((c) => fits(c) !== null);
});

/** Codes and categories that look like a search which finds nothing at all. */
export const suggestions = computed<string[]>(() => {
  const q = search.value.trim();
  if (!q || filtered.value.length || foundWithoutFilters.value) return [];
  const names = categoryTree.value.flatMap((n) => [categoryLabel(n.name), ...n.subs.map((s) => subcategoryLabel(s.name))]);
  return rankCandidates(q, [...names, ...components.value.map((c) => c.part_code)], 3);
});

export interface CategoryNode {
  name: string;
  count: number;
  subs: Array<{ name: string; count: number }>;
}

export const categoryTree = computed<CategoryNode[]>(() => {
  const m = new Map<string, Map<string, number>>();
  for (const c of components.value) {
    const cat = categoryOf(c);
    let subs = m.get(cat);
    if (!subs) m.set(cat, (subs = new Map()));
    subs.set(c.subcategory, (subs.get(c.subcategory) ?? 0) + 1);
  }
  return [...m.entries()]
    .map(([name, subs]) => ({
      name,
      count: [...subs.values()].reduce((a, b) => a + b, 0),
      subs: [...subs.entries()].filter(([s]) => s).map(([s, count]) => ({ name: s, count })).sort((a, b) => compareText(subcategoryLabel(a.name), subcategoryLabel(b.name))),
    }))
    .sort((a, b) => (a.name === UNCATEGORIZED ? 1 : b.name === UNCATEGORIZED ? -1 : compareText(categoryLabel(a.name), categoryLabel(b.name))));
});

export const storagePlaces = computed(() => {
  const m = new Map<string, number>();
  for (const c of components.value) {
    const l = c.location.trim();
    if (l) m.set(l, (m.get(l) ?? 0) + 1);
  }
  return [...m.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => compareText(a.name, b.name));
});

/** Storage place is shown once it is used, unless the owner chose otherwise (section 2 of the brief). */
export const showStoragePlace = computed(() => {
  const mode = settings.value?.show_storage_place ?? 'auto';
  return mode === 'show' || (mode === 'auto' && storagePlaces.value.length > 0);
});

export const stats = computed(() => {
  let pieces = 0;
  let low = 0;
  for (const c of components.value) {
    pieces += c.quantity;
    if (isLowStock(c)) low++;
  }
  return { parts: components.value.length, pieces, categories: categoryTree.value.length, low };
});

/** Counts the changes made in place. A list that was read before the last one does not have it. */
let changes = 0;

export async function loadInventory(): Promise<void> {
  const before = changes;
  const [list, use, cols] = await Promise.all([api.listComponents(), api.projectUsage(), api.listCustomColumns()]);
  if (changes !== before) return loadInventory();
  batch(() => {
    components.value = list;
    usage.value = new Map(use.map((u) => [u.component_id, u]));
    customColumns.value = cols;
    loaded.value = true;
    const ids = new Set(list.map((c) => c.id));
    if ([...selection.value].some((id) => !ids.has(id))) selection.value = new Set([...selection.value].filter((id) => ids.has(id)));
    if (detailId.value !== null && !ids.has(detailId.value)) detailId.value = null;
  });
}

export async function refreshUsage(): Promise<void> {
  const use = await api.projectUsage();
  usage.value = new Map(use.map((u) => [u.component_id, u]));
}

/** Replaces or adds one part without reloading the list. */
export function upsertLocal(c: Component): void {
  changes++;
  const list = components.value;
  const i = list.findIndex((x) => x.id === c.id);
  components.value = i === -1 ? [...list, c] : [...list.slice(0, i), c, ...list.slice(i + 1)];
}

export function removeLocal(ids: number[]): void {
  changes++;
  const drop = new Set(ids);
  components.value = components.value.filter((c) => !drop.has(c.id));
  if (ids.some((id) => selection.value.has(id))) selection.value = new Set([...selection.value].filter((id) => !drop.has(id)));
}

export function clearFilters(): void {
  batch(() => {
    filterCategory.value = null;
    filterSubcategory.value = null;
    filterLocation.value = null;
    lowStockOnly.value = false;
    search.value = '';
  });
}
