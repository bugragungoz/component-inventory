import { describe, expect, it } from 'vitest';
import { TAXONOMY, categoryIcon, subcategoryIcon } from '../domain/taxonomy';
import { CATEGORY_ICONS } from './categoryIcons';
import { UI_ICONS } from './icons';

/** Names that share one drawing on purpose, because they mean the same thing. */
const SAME_DRAWING = [
  ['bjt-npn', 'transistor'],
  ['pcb', 'pcb-board'],
  ['scr', 'thyristor'],
];

describe('icon sets', () => {
  it('has a drawing for every icon the taxonomy names', () => {
    const named = TAXONOMY.flatMap((c) => [c.icon, ...c.subcategories.map((s) => s.icon)]);
    expect(named.filter((name) => !CATEGORY_ICONS[name])).toEqual([]);
  });

  it('has a drawing for the fallbacks and for names from the old app', () => {
    const categories = ['', 'My own parts', 'Connectors & Sockets', 'Electromechanical', 'Legacy Parts', 'Protection Devices'];
    const subcategories = ['Ferrite Core', 'Knob / Hardware', 'PCB / Board', 'Soldering Supplies', 'Fuse', 'PPTC Resettable Fuse'];
    const named = [...categories.map(categoryIcon), ...subcategories.map((s) => subcategoryIcon('My own parts', s))];
    expect(named.filter((name) => !CATEGORY_ICONS[name])).toEqual([]);
  });

  it('never gives an interface icon and a category icon the same name', () => {
    expect(Object.keys(UI_ICONS).filter((name) => name in CATEGORY_ICONS)).toEqual([]);
  });

  it('never draws two different names alike, except the listed ones', () => {
    const names = new Map<string, string[]>();
    for (const [name, paths] of [...Object.entries(UI_ICONS), ...Object.entries(CATEGORY_ICONS)]) {
      const drawing = paths.join('|');
      names.set(drawing, [...(names.get(drawing) ?? []), name]);
    }
    const shared = [...names.values()].filter((n) => n.length > 1).map((n) => n.sort());
    expect(shared.sort((a, b) => a[0]!.localeCompare(b[0]!))).toEqual(SAME_DRAWING);
  });
});
