import { beforeEach, describe, expect, it } from 'vitest';
import type { Component } from '../api/types';
import { LOCALES, setLocale } from '../i18n';
import { categoryLabel, subcategoryLabel } from '../features/inventory/labels';
import { categoryTree, components, customColumns, filterCategory, filtered, search, sort, suggestions } from './inventory';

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
  filterCategory.value = null;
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

describe('search', () => {
  const find = (query: string) => { search.value = query; return codes(); };
  const stock = () => [
    part('RC0603FR-0710KL', { category: 'Resistors', subcategory: 'Thick Film', resistance: '10k', tolerance: '1%', power_rating: 0.1, custom_fields: { cc_raf: 'Mavi kutu', cc_boy: '2.5' } }),
    part('RC0603FR-07210KL', { category: 'Resistors', subcategory: 'Thick Film', resistance: '210k', tolerance: '0.1%' }),
    part('CRG-4K7', { category: 'Resistors', resistance: '4K7' }),
    part('GRM188', { category: 'Capacitors', description: '4.7uF 25V X5R', preferred_supplier: 'Özdisan' }),
    part('BC547B', { category: 'Transistors', subcategory: 'BJT NPN', attributes: { bjt_type: 'NPN', hfe: '200' }, current_max: 0.1 }),
    part('NE555P', { category: 'ICs', package: 'DIP-8' }),
  ];

  it('knows the category words of the screen, and the English ones', () => {
    components.value = stock();
    expect(find('dirençler')).toHaveLength(3);
    expect(find('kalın film')).toHaveLength(2);
    expect(find('resistors')).toHaveLength(3);
    expect(find('entegre')).toEqual(['NE555P']);
    setLocale('de');
    expect(find('widerst')).toHaveLength(3);
  });

  it('finds what the table and the panel show: value, tolerance, power, parameters, columns of the owner', () => {
    components.value = stock();
    expect(find('1%')).toEqual(['RC0603FR-0710KL']);
    expect(find('10k')).toEqual(['RC0603FR-0710KL']);
    expect(find('4,7k')).toEqual(['CRG-4K7']);
    expect(find('4,7uF')).toEqual(['GRM188']);
    expect(find('0,1 W')).toEqual(['RC0603FR-0710KL']);
    expect(find('100mA')).toEqual(['BC547B']);
    expect(find('npn')).toEqual(['BC547B']);
    expect(find('mavi kutu')).toEqual(['RC0603FR-0710KL']);
    expect(find('2,5')).toEqual(['RC0603FR-0710KL']);
  });

  it('sees a change of a part at once', () => {
    components.value = stock();
    expect(find('çekmece')).toEqual([]);
    components.value = components.value.map((c) => (c.part_code === 'NE555P' ? { ...c, location: 'Çekmece 4' } : c));
    expect(codes()).toEqual(['NE555P']);
  });

  it('puts the code itself first, then the codes that start with the text, each group in the chosen order', () => {
    components.value = [part('A10KLM358X', { quantity: 9 }), part('LM358N', { quantity: 1 }), part('LM358DR', { quantity: 5 }), part('LM358', { quantity: 3 }), part('KA358', { quantity: 7, description: 'like LM358' })];
    expect(find('lm358')).toEqual(['LM358', 'LM358DR', 'LM358N', 'A10KLM358X', 'KA358']);
    sort.value = { column: 'quantity', direction: 'desc' };
    expect(codes()).toEqual(['LM358', 'LM358DR', 'LM358N', 'A10KLM358X', 'KA358']);
    sort.value = { column: 'quantity', direction: 'asc' };
    expect(codes()).toEqual(['LM358', 'LM358N', 'LM358DR', 'KA358', 'A10KLM358X']);
    search.value = '';
    expect(codes()).toEqual(['LM358N', 'LM358', 'LM358DR', 'KA358', 'A10KLM358X']);
  });

  it('finds a code by its beginning also where that looks like a value', () => {
    components.value = [part('1N60'), part('1K5-0805', { category: 'Resistors' }), part('D-1N60', { description: '1N60' })];
    expect(find('1n')).toEqual(['1N60']);
  });

  it('offers what a mistyped word was meant to be, and nothing while something is found', () => {
    components.value = stock();
    expect(find('BC574')).toEqual([]);
    expect(suggestions.value[0]).toBe('BC547B');
    find('kondansotor');
    expect(suggestions.value).toEqual(['Kondansatörler']);
    find('bc547');
    expect(suggestions.value).toEqual([]);
  });

  it('offers nothing when only the chosen category hides the part', () => {
    components.value = stock();
    filterCategory.value = 'Resistors';
    expect(find('BC547B')).toEqual([]);
    expect(suggestions.value).toEqual([]);
  });
});

describe('sorting', () => {
  const sorted = (column: string, direction: 'asc' | 'desc' = 'asc') => { sort.value = { column, direction }; return codes(); };
  const column = (col_key: string, col_type: string) => ({ id: 1, col_key, col_label: col_key, col_type, is_visible: true, order_index: 0 });

  it('puts values in the order of their size', () => {
    components.value = ['220', '150k', '91k', '10k', '5m', '4k7', '1k', '1M', '0R22'].map((resistance) => part(resistance, { resistance }));
    expect(sorted('resistance')).toEqual(['5m', '0R22', '220', '1k', '4k7', '10k', '91k', '150k', '1M']);
    expect(sorted('resistance', 'desc')).toEqual(['1M', '150k', '91k', '10k', '4k7', '1k', '220', '0R22', '5m']);
  });

  it('and tolerances', () => {
    components.value = ['10%', '1%', '0.1%', '±5%', '0,5%'].map((tolerance) => part(tolerance, { tolerance }));
    expect(sorted('tolerance')).toEqual(['0.1%', '0,5%', '1%', '±5%', '10%']);
  });

  it('sorts parameters and number columns of the owner as numbers, in either notation', () => {
    const values = ['10', '2', '1,25', '1.5', '0.7', '0.55', '0,25', '0.5'];
    const order = ['0,25', '0.5', '0.55', '0.7', '1,25', '1.5', '2', '10'];
    components.value = values.map((v) => part(v, { attributes: { vf: v }, custom_fields: { cc_boy: v } }));
    customColumns.value = [column('cc_boy', 'number')];
    expect(sorted('attr:vf')).toEqual(order);
    expect(sorted('cc_boy')).toEqual(order);
  });

  it('sorts by a column from the old app, whose key has no prefix', () => {
    customColumns.value = [column('raf_no', 'text')];
    components.value = [part('A', { custom_fields: { raf_no: 'Şasi' } }), part('B', { custom_fields: { raf_no: 'Çekmece' } }), part('C', { custom_fields: { raf_no: 'Kutu' } })];
    expect(sorted('raf_no')).toEqual(['B', 'C', 'A']);
    expect(sorted('raf_no', 'desc')).toEqual(['A', 'C', 'B']);
  });

  it('keeps words behind numbers, and parts without a value at the end in both directions', () => {
    components.value = [part('empty'), part('word', { resistance: 'jumper' }), part('small', { resistance: '10' }), part('big', { resistance: '10k' })];
    expect(sorted('resistance')).toEqual(['small', 'big', 'word', 'empty']);
    expect(sorted('resistance', 'desc')).toEqual(['word', 'big', 'small', 'empty']);
    components.value = [part('none'), part('five', { voltage_max: 5 }), part('zero', { voltage_max: 0 })];
    expect(sorted('voltage_max')).toEqual(['zero', 'five', 'none']);
    expect(sorted('voltage_max', 'desc')).toEqual(['five', 'zero', 'none']);
  });
});
