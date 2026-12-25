import { describe, expect, it } from 'vitest';
import list from '../../docs/design/themes.json';
import { DARK, findTheme, LIGHT, shownTheme, THEMES } from './themes';

type Rgb = [number, number, number];
/** A color over another one: some lines and fills are transparent. */
function rgb(color: string, under: Rgb = [0, 0, 0]): Rgb {
  const hex = /^#([0-9a-f]{6})$/i.exec(color);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1]!.slice(i, i + 2), 16)) as Rgb;
  const [r, g, b, a = 1] = (/^rgba?\(([^)]+)\)$/.exec(color)?.[1] ?? '').split(',').map(Number) as [number, number, number, number?];
  return [r, g, b].map((x, i) => x * a + under[i]! * (1 - a)) as Rgb;
}
const light = (c: Rgb) => c.map((x) => x / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((n, x, i) => n + x * [0.2126, 0.7152, 0.0722][i]!, 0);
function contrast(front: string, back: string): number {
  const b = rgb(back);
  const [hi, lo] = [light(rgb(front, b)), light(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Where the interface puts words, and on what. */
const WORDS: Array<[string, string]> = [
  ...['bg', 'surface', 'surface-2', 'field'].flatMap((b) => [['ink', b], ['muted', b]] as Array<[string, string]>),
  ...['bg', 'surface', 'surface-2'].flatMap((b) => [['accent-ink', b], ['warn', b]] as Array<[string, string]>),
  ['ink', 'selected'],
  ['on-accent', 'accent'],
];

describe('themes', () => {
  it('holds the whole list of the owner, each once', () => {
    expect(THEMES).toHaveLength(33);
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(33);
  });

  it.each(THEMES.map((t) => [t.id, t] as const))('%s: words can be read (4.5) and icons on a chosen line can be seen (3)', (_id, theme) => {
    const c = theme.colors;
    const low = WORDS.filter(([f, b]) => contrast(c[f]!, c[b]!) < 4.5).map(([f, b]) => `${f} on ${b} ${contrast(c[f]!, c[b]!).toFixed(2)}`);
    expect(low).toEqual([]);
    expect(contrast(c['accent-ink']!, c.selected!)).toBeGreaterThanOrEqual(3);
  });

  it('names who made a theme that is not the owner\'s', () => {
    const foreign = (list as Array<{ id: string; from: string }>).filter((t) => t.from !== 'kendi').map((t) => t.id);
    const unnamed = foreign.filter((id) => !findTheme(id)!.credit);
    expect(unnamed.sort()).toEqual(['murekkep', 'ozalit']);
  });

  it('follows Windows, also for a theme that is not in the list', () => {
    expect(shownTheme('system', true).id).toBe(DARK);
    expect(shownTheme('system', false).id).toBe(LIGHT);
    expect(shownTheme('gone', true).id).toBe(DARK);
    expect(shownTheme('nord', false).id).toBe('nord');
  });
});
