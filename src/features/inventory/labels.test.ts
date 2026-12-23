import { afterEach, describe, expect, it } from 'vitest';
import { TAXONOMY } from '../../domain/taxonomy';
import { LOCALES, setLocale } from '../../i18n';
import { categoryLabel, storedCategory, storedSubcategory, subcategoryLabel } from './labels';

afterEach(() => setLocale('en'));

describe('names that the screen shows come back as the stored ones', () => {
  it.each(LOCALES.map((l) => l.code))('%s: every category and subcategory', (code) => {
    setLocale(code);
    const wrong: string[] = [];
    for (const c of TAXONOMY) {
      if (storedCategory(categoryLabel(c.name)) !== c.name) wrong.push(`${c.name}: ${categoryLabel(c.name)} -> ${storedCategory(categoryLabel(c.name))}`);
      const seen = new Set<string>();
      for (const s of c.subcategories) {
        const label = subcategoryLabel(s.name);
        // Two names with one label cannot be told apart; the first one is taken.
        if (seen.has(label.toLowerCase())) continue;
        seen.add(label.toLowerCase());
        if (storedSubcategory(label, c.name) !== s.name) wrong.push(`${c.name} / ${s.name}: ${label} -> ${storedSubcategory(label, c.name)}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('reads any case and spacing, and leaves names of the owner as they are', () => {
    expect(storedCategory(' ENTEGRELER ')).toBe('ICs');
    expect(storedCategory('Kategorisiz')).toBe('Uncategorized');
    expect(storedCategory('Eski radyo parçaları')).toBe('Eski radyo parçaları');
    expect(storedSubcategory('elektrolitik', 'Capacitors')).toBe('Electrolytic');
    expect(storedSubcategory('Benim kutum', 'Capacitors')).toBe('Benim kutum');
    expect(storedSubcategory('')).toBe('');
  });
});
