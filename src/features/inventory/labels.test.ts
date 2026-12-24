import { afterEach, describe, expect, it } from 'vitest';
import { TAXONOMY } from '../../domain/taxonomy';
import { LOCALES, setLocale } from '../../i18n';
import { categoryLabel, storedCategory, storedSubcategory, subcategoryLabel, valueText } from './labels';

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

describe('valueText (parameters and columns of the owner, stored as text)', () => {
  it('writes numbers the way the language does, with every digit, and leaves other text alone', () => {
    setLocale('tr');
    expect(valueText('17.5', true)).toBe('17,5');
    expect(valueText('0.0004', true)).toBe('0,0004');
    expect(valueText(1250.5, true)).toBe('1.250,5');
    expect(valueText('63 nC', true)).toBe('63 nC');
    expect(valueText('17.5', false)).toBe('17.5');
    expect(valueText(undefined, true)).toBe('');
  });
});
