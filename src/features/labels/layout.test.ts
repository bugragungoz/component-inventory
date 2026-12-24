import { describe, expect, it } from 'vitest';
import { pageCount, placeLabels, SHEETS } from './layout';

const a4 = SHEETS.find((s) => s.id === 'a4-2x7')!;

describe('label layout', () => {
  it('fills rows left to right, then the next page', () => {
    const p = placeLabels(a4, 15);
    expect(p[0]).toMatchObject({ page: 0, x: 4.65, y: 15.15 });
    expect(p[1]!.x).toBeCloseTo(4.65 + 101.6);
    expect(p[2]!.y).toBeCloseTo(15.15 + 38.1);
    expect(p[14]).toMatchObject({ page: 1, x: 4.65, y: 15.15 });
    expect(pageCount(a4, 15)).toBe(2);
  });

  it('every label stays on the page', () => {
    for (const s of SHEETS) {
      for (const l of placeLabels(s, s.cols * s.rows)) {
        expect(l.x + s.labelW).toBeLessThanOrEqual(s.pageW + 1e-9);
        expect(l.y + s.labelH).toBeLessThanOrEqual(s.pageH + 1e-9);
      }
    }
  });

  it('puts 2 x 7 labels in the middle of the usual sheet', () => {
    const last = placeLabels(a4, 14)[13]!;
    expect(a4.pageW - last.x - a4.labelW).toBeCloseTo(a4.marginX);
    expect(a4.pageH - last.y - a4.labelH).toBeCloseTo(a4.marginY);
  });

  it('skips used slots on the first sheet', () => {
    const p = placeLabels(a4, 1, 3);
    expect(p[0]!.x).toBeCloseTo(4.65 + 101.6);
    expect(p[0]!.y).toBeCloseTo(15.15 + 38.1);
  });
});
