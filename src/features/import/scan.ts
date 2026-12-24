/**
 * The words that text recognition finds on a picture of a page, as the places that pdfLayout.ts
 * reads. A picture gives the box around the ink of each word; a PDF gives the base line and the
 * size of the font, so these are worked out from the letters.
 */
import type { RecognizedPage, RecognizedWord } from '../../api/types';
import type { PdfPage } from './pdfLayout';

/** The longer side of the picture a page is drawn to: about 300 dots per inch on A4. */
export const SCAN_PIXELS = 3500;

const HANGS = /[gjpqyçşğQ,;()[\]{}|@$/]/;
const TALL = /[A-ZÇĞİÖŞÜ0-9bdfhklt]/;
/** The height of a capital letter or a digit, as a part of the font size. */
const CAPITAL = 0.72;
/** The white beside the ink of a letter, as a part of the font size. A PDF counts it to the word. */
const SIDE = 0.06;

/** Letters that recognition puts for digits: "ı", "I" and "l" for 1, "O" for 0. Changed only where nothing but a digit makes sense. */
export function digitsOf(text: string): string {
  if (/^[ıIl|]$/.test(text)) return '1';
  // Diodes are numbered 1N4148, 1N4007: four digits after the N, then at most a few letters.
  if (/^[ıIl|]N\d{4}(?!\d)/.test(text)) return `1${text.slice(1)}`;
  const digits = text.replace(/[ıIl|]/g, '1').replace(/[Oo]/g, '0');
  return /\d/.test(text) && /^%?\d[\d.,]*%?$/.test(digits) ? digits : text;
}

const median = (v: number[]) => (v.length ? v.slice().sort((a, b) => a - b)[Math.floor(v.length / 2)]! : 0);

export function pageFromScan(page: RecognizedPage): PdfPage {
  // Points, as in a PDF, so that both kinds of page have texts of about ten units.
  const scale = 842 / Math.max(page.width, page.height, 1);
  const turn = (-page.angle * Math.PI) / 180;
  const straight = (w: RecognizedWord): RecognizedWord => {
    if (!turn) return w;
    const x = w.x + w.w / 2 - page.width / 2;
    const y = w.y + w.h / 2 - page.height / 2;
    return { ...w, x: x * Math.cos(turn) - y * Math.sin(turn) + page.width / 2 - w.w / 2, y: x * Math.sin(turn) + y * Math.cos(turn) + page.height / 2 - w.h / 2 };
  };
  const words = page.lines.map((l) => l.filter((w) => w.text.trim()).map(straight));
  const sizeOf = (w: RecognizedWord) => (TALL.test(w.text) && !HANGS.test(w.text) ? w.h / CAPITAL : null);
  const usual = median(words.flat().flatMap((w) => sizeOf(w) ?? []));
  return {
    items: words.flatMap((line) => {
      const size = median(line.flatMap((w) => sizeOf(w) ?? [])) || usual || median(line.map((w) => w.h));
      const base = median(line.filter((w) => !HANGS.test(w.text)).map((w) => w.y + w.h)) || median(line.map((w) => w.y + w.h)) - 0.2 * size;
      return line.map((w) => ({ text: digitsOf(w.text), x: (w.x - SIDE * size) * scale, y: base * scale, w: (w.w + 2 * SIDE * size) * scale, h: size * scale }));
    }),
    links: [],
  };
}
