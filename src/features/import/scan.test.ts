import { describe, expect, it } from 'vitest';
import type { RecognizedPage, RecognizedWord } from '../../api/types';
import { rowsFromPages } from './pdfLayout';
import { digitsOf, pageFromScan } from './scan';

/** A word as recognition gives it: the box of its ink, 50 pixels of font size, on base line `y`. */
const word = (text: string, x: number, y: number): RecognizedWord => {
  const hangs = /[gjpqyçş,()]/.test(text) ? 10 : 0;
  const tall = /[A-ZÇĞİÖŞÜ0-9bdfhklt]/.test(text) ? 36 : 26;
  return { text, x, y: y - tall, w: text.length * 24, h: tall + hangs };
};
const page = (lines: RecognizedWord[][], angle = 0): RecognizedPage => ({ width: 2480, height: 3500, angle, lines });

const order = [
  [word('Ürün', 100, 400), word('Kodu', 215, 400)], [word('Adet', 1200, 400)], [word('Tutar', 1700, 400)],
  [word('LM358DR', 100, 500)], [word('5', 1200, 500)], [word('17,50', 1700, 500), word('TL', 1840, 500)],
  [word('NE555P', 100, 600)], [word('ı', 1200, 600)], [word('4,25', 1700, 600), word('TL', 1816, 600)],
];

describe('the words of a scanned page', () => {
  it('stand on one base line whatever letters they have', () => {
    const { items } = pageFromScan(page([[word('Çift', 100, 500), word('oran', 260, 500), word('gyp', 400, 500)]]));
    expect(new Set(items.map((i) => i.y.toFixed(1))).size).toBe(1);
    expect(new Set(items.map((i) => i.h.toFixed(1))).size).toBe(1);
  });

  it('are read as a table', () => {
    const { rows } = rowsFromPages([pageFromScan(page(order))]);
    expect(rows.map((r) => [r['Ürün Kodu'], r.Adet])).toEqual([['LM358DR', '5'], ['NE555P', '1']]);
  });

  it('are read when the paper lay a little askew', () => {
    const angle = 1.5;
    const turn = (angle * Math.PI) / 180;
    const askew = order.map((l) => l.map((w) => {
      const x = w.x + w.w / 2 - 1240;
      const y = w.y + w.h / 2 - 1750;
      return { ...w, x: x * Math.cos(turn) - y * Math.sin(turn) + 1240 - w.w / 2, y: x * Math.sin(turn) + y * Math.cos(turn) + 1750 - w.h / 2 };
    }));
    expect(rowsFromPages([pageFromScan(page(askew, angle))]).rows.map((r) => [r['Ürün Kodu'], r.Adet])).toEqual([['LM358DR', '5'], ['NE555P', '1']]);
  });
});

it('letters are taken for digits only in a number', () => {
  expect(['ı', '1O', '2.5OO', '%2O', 'l00'].map(digitsOf)).toEqual(['1', '10', '2.500', '%20', '100']);
  expect(['LM358DR', 'IO', 'Ol', '1O kΩ', 'Oda', '10A'].map(digitsOf)).toEqual(['LM358DR', 'IO', 'Ol', '1O kΩ', 'Oda', '10A']);
});

it('a diode number starts with a digit: no maker writes IN4148', () => {
  expect(['IN4148W', 'lN4007', 'ıN5819', 'IN4742A,'].map(digitsOf)).toEqual(['1N4148W', '1N4007', '1N5819', '1N4742A,']);
  expect(['INA219', 'IN74HC04', 'IN', 'IN41', 'LIN4148', 'IN12345'].map(digitsOf)).toEqual(['INA219', 'IN74HC04', 'IN', 'IN41', 'LIN4148', 'IN12345']);
});
