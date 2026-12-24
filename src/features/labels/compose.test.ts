import { describe, expect, it } from 'vitest';
import { composeLabel, type LabelRow } from './compose';

const width = (text: string, size: number) => text.length * size * 0.6;
/** Room for text on the three sheets, next to the QR code. */
const BOXES = { 'a4-2x7': { width: 70.5, height: 33.7, big: 5.2, small: 3 }, 'a4-3x8': { width: 34.9, height: 29.5, big: 5.2, small: 3 }, 'roll-50x25': { width: 22.8, height: 20.6, big: 4.2, small: 2.5 } };
const rows = (place: string): LabelRow[] => [
  { kind: 'category', text: 'Sensors / Current' }, { kind: 'description', text: 'Hall effect current sensor with analog output and a long text that nobody needs on a label' },
  { kind: 'package', text: 'Package: SOIC-8' }, { kind: 'place', text: `Storage place: ${place}` },
];
const code = (lines: ReturnType<typeof composeLabel>) => lines.filter((l) => l.font === 'code').map((l) => l.text).join('');
const place = (lines: ReturnType<typeof composeLabel>) => lines.filter((l) => l.font === 'bold').map((l) => l.text).join(' ');

describe.each(Object.entries(BOXES))('a label on %s', (_, box) => {
  it('shows whole codes, so different parts look different', () => {
    for (const c of ['ACS712ELCTR-05B-T', 'ACS712ELCTR-20A-T', 'CFR-25JB-52-10K', 'CFR-25JB-52-100K', '0.96 inch OLED Ekran I2C', '100nF 0805 SMD Kondansatör 50V X7R']) {
      expect(code(composeLabel(c, rows('Drawer 3 / Slot 12'), box, width)).replace(/\s/g, '')).toBe(c.replace(/\s/g, ''));
    }
  });

  it('shows the whole storage place', () => {
    expect(place(composeLabel('ACS712ELCTR-05B-T', rows('Drawer 3 / Slot 12'), box, width))).toBe('Storage place: Drawer 3 / Slot 12');
  });

  it('stays inside, with the largest letters that fit', () => {
    for (const c of ['NE555', 'ACS712ELCTR-05B-T', 'X'.repeat(300)]) {
      for (const l of composeLabel(c, rows('Kısa'), box, width)) {
        expect(l.y + l.size).toBeLessThanOrEqual(box.height);
        expect(width(l.text, l.size)).toBeLessThanOrEqual(box.width + 1e-6);
      }
    }
    expect(composeLabel('NE555', rows('Kısa'), box, width)[0]).toMatchObject({ text: 'NE555', size: box.big });
  });
});
