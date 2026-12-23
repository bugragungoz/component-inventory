import { beforeEach, describe, expect, it } from 'vitest';
import type { Component } from '../api/types';
import { LOCALES, setLocale } from '../i18n';
import { categoryLabel, subcategoryLabel } from '../features/inventory/labels';
import { categoryTree, components, filtered, search, sort } from './inventory';

let id = 0;
/** A part as the core sends it; only the given fields matter to a test. */
const part = (part_code: string, extra: Partial<Component> = {}): Component => ({
  id: ++id, part_code, category: 'Uncategorized', subcategory: '', quantity: 1, package: '', manufacturer: '', mpn: '', location: '', preferred_supplier: '',
  voltage_max: null, current_max: null, resistance: '', tolerance: '', power_rating: null, description: '', datasheet_url: '', unit_price: null, notes: '',
  image_path: '', attributes: {}, custom_fields: {}, created_at: '2026-01-01 10:00:00', updated_at: '2026-01-01 10:00:00', ...extra,
});
const codes = () => filtered.value.map((c) => c.part_code);

beforeEach(() => {
  setLocale('tr');
  search.value = '';
  sort.value = { column: 'part_code', direction: 'asc' };
});

describe('categories are ordered by the names the screen shows', () => {
  const NAMES = ['Capacitors', 'Resistors', 'Diodes', 'ICs', 'Mechanical', 'Thyristors', 'Modules', 'Uncategorized'];

  it.each(LOCALES.map((l) => l.code))('%s: in the sidebar, with "Uncategorized" last', (code) => {
    setLocale(code);
    components.value = NAMES.map((category) => part(category, { category }));
    const shown = categoryTree.value.map((n) => categoryLabel(n.name));
    const collator = new Intl.Collator(code, { sensitivity: 'base', numeric: true });
    expect(shown.slice(0, -1)).toEqual([...shown.slice(0, -1)].sort(collator.compare));
    expect(categoryTree.value.at(-1)!.name).toBe('Uncategorized');
  });

  it('subcategories too', () => {
    components.value = ['Zener', 'Fast Recovery', 'Rectifier', 'Schottky'].map((subcategory) => part(subcategory, { category: 'Diodes', subcategory }));
    const shown = categoryTree.value[0]!.subs.map((s) => subcategoryLabel(s.name));
    expect(shown).toEqual([...shown].sort(new Intl.Collator('tr').compare));
  });

  it('and in the table when it is sorted by category or subcategory', () => {
    components.value = [
      part('C1', { category: 'Capacitors', subcategory: 'Electrolytic' }), part('R1', { category: 'Resistors', subcategory: 'Carbon Film' }),
      part('D1', { category: 'Diodes', subcategory: 'Rectifier' }), part('U1', { category: 'ICs', subcategory: 'Op-Amp' }),
    ];
    for (const column of ['category', 'subcategory'] as const) {
      sort.value = { column, direction: 'asc' };
      const shown = filtered.value.map((c) => (column === 'category' ? categoryLabel(c.category) : subcategoryLabel(c.subcategory)));
      expect(shown).toEqual([...shown].sort(new Intl.Collator('tr').compare));
    }
    sort.value = { column: 'category', direction: 'desc' };
    expect(codes()).toEqual(['C1', 'U1', 'D1', 'R1']);
  });
});
