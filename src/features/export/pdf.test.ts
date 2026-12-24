import { describe, expect, it } from 'vitest';
import { LINE_MM, paginate, pdfColumns, type Row } from './pdf';

const row = (lines: number): Row => [['CODE'], Array.from({ length: lines }, (_, i) => `line ${i}`)];
const height = (page: Row[]) => page.reduce((n, r) => n + Math.max(...r.map((c) => c.length)), 0) * LINE_MM;

describe('pages of the printed list', () => {
  it('hold as many rows as fit, and lose none', () => {
    const rows = Array.from({ length: 100 }, (_, i) => row(1 + (i % 3)));
    const pages = paginate(rows, 100, 200);
    expect(pages.flat()).toEqual(rows);
    expect(height(pages[0]!)).toBeLessThanOrEqual(100);
    for (const p of pages.slice(1)) expect(height(p)).toBeLessThanOrEqual(200);
    expect(pages[1]!.length).toBeGreaterThan(pages[0]!.length);
  });

  it('go on with a row that is longer than a page', () => {
    const pages = paginate([row(1), row(200)], 100, 200);
    for (const p of pages) expect(height(p)).toBeLessThanOrEqual(200);
    expect(pages.flat().flatMap((r) => r[1]!).filter((l) => l !== 'line 0')).toEqual(Array.from({ length: 199 }, (_, i) => `line ${i + 1}`));
  });

  it('exist once for an empty list', () => {
    expect(paginate([], 100, 200)).toEqual([[]]);
  });

  it('have room for a large count in one line', () => {
    // A digit of the fixed-width font is 0.6 of its size of 2.8 mm; 2 mm stay free.
    const count = pdfColumns(true).find((c) => c.key === 'quantity')!;
    expect('10,000,000'.length * 0.6 * 2.8).toBeLessThanOrEqual(count.width - 2);
  });

  it('are filled by the columns, with and without the storage place', () => {
    for (const withPlace of [true, false]) expect(pdfColumns(withPlace).reduce((n, c) => n + c.width, 0)).toBe(186);
  });
});
