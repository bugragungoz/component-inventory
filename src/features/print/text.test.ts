import { describe, expect, it } from 'vitest';
import { cutMiddle, fitText, localDay, wrapText } from './text';

/** Every letter is 0.6 of its size wide, like the font of the part codes. */
const width = (text: string, size: number) => text.length * size * 0.6;
const at = (size: number) => (text: string) => width(text, size);

describe('text on paper', () => {
  it('wraps at spaces and dashes and keeps every letter', () => {
    expect(wrapText('Storage place: Drawer 3 / Slot 12', 16 * 0.6, at(1))).toEqual(['Storage place:', 'Drawer 3 / Slot', '12']);
    expect(wrapText('ACS712ELCTR-05B-T', 12 * 0.6, at(1))).toEqual(['ACS712ELCTR-', '05B-T']);
    expect(wrapText('ABCDEFGHIJKLMNOP', 6 * 0.6, at(1)).join('')).toBe('ABCDEFGHIJKLMNOP');
    expect(wrapText('一二三四五', 2 * 0.6, at(1))).toEqual(['一二', '三四', '五']);
    expect(wrapText('', 10, at(1))).toEqual([]);
  });

  it('makes the letters smaller, then takes a second line, and cuts last', () => {
    expect(fitText('NE555', { width: 40, sizes: [5, 4, 3], lines: 2 }, width)).toEqual({ size: 5, lines: ['NE555'], cut: false });
    expect(fitText('ACS712ELCTR-05B', { width: 40, sizes: [5, 4, 3], lines: 2 }, width)).toEqual({ size: 4, lines: ['ACS712ELCTR-05B'], cut: false });
    expect(fitText('ACS712ELCTR-05B-T-LONGER', { width: 30, sizes: [5, 4, 3], lines: 2 }, width)).toMatchObject({ size: 4, cut: false });
    expect(fitText('X'.repeat(200), { width: 30, sizes: [5, 4, 3], lines: 2 }, width)).toMatchObject({ size: 3, cut: true });
  });

  it('cuts a code in the middle, so that its ending stays', () => {
    const cut = (code: string) => fitText(code, { width: 9, sizes: [1], lines: 1 }, width).lines[0]!;
    expect(cut('CFR-25JB-52-10K-0123456789')).toMatch(/^CFR-25J.*56789$/);
    expect(cut('CFR-25JB-52-AAAA-BBBB-10K')).not.toBe(cut('CFR-25JB-52-AAAA-BBBB-47K'));
    expect(cutMiddle('ABCDEFGH', 5)).toBe('AB...GH'.replace('...', '…'));
  });

  it('takes the day of the clock on the wall for a file name', () => {
    expect(localDay(new Date(2026, 11, 24, 1, 30))).toBe('2026-12-24');
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});
