/** Text for labels and lists: it is wrapped or made smaller before anything is left out. */

type Measure = (text: string) => number;

/** Pieces a line may end after. A point is none: "3.3" stays together. */
const PIECES = /[^\s\-_/;+]*[\s\-_/;+]+|[^\s\-_/;+]+/g;

export function wrapText(text: string, width: number, measure: Measure): string[] {
  const lines: string[] = [];
  let line = '';
  const flush = () => {
    if (line.trim()) lines.push(line.trim());
    line = '';
  };
  for (const piece of text.replace(/\s+/g, ' ').trim().match(PIECES) ?? []) {
    if (measure((line + piece).trimEnd()) <= width) {
      line += piece;
      continue;
    }
    flush();
    // Wider than a whole line (a long code, or Chinese, which has no spaces): break anywhere.
    for (const letter of piece) {
      if (line && measure((line + letter).trimEnd()) > width) flush();
      line += letter;
    }
  }
  flush();
  return lines;
}

/** `keep` letters of a text, from both ends: part codes differ at the end more often than at the start. */
export function cutMiddle(text: string, keep: number): string {
  const letters = [...text];
  if (letters.length <= keep) return text;
  const head = Math.max(1, Math.floor((keep - 1) / 2));
  const tail = Math.max(1, keep - 1 - head);
  return `${letters.slice(0, head).join('').trimEnd()}…${letters.slice(-tail).join('').trimStart()}`;
}

export interface Fitted { size: number; lines: string[]; cut: boolean }

/** The largest letters that take the whole text, on as few lines as possible; the middle goes only when nothing else helps. */
export function fitText(text: string, box: { width: number; sizes: number[]; lines: number }, width: (text: string, size: number) => number): Fitted {
  for (let count = 1; count <= box.lines; count++) {
    for (const size of box.sizes) {
      const lines = wrapText(text, box.width, (s) => width(s, size));
      if (lines.length <= count) return { size, lines, cut: false };
    }
  }
  const size = box.sizes.at(-1)!;
  for (let keep = [...text].length - 1; keep > 2; keep--) {
    const lines = wrapText(cutMiddle(text, keep), box.width, (s) => width(s, size));
    if (lines.length <= box.lines) return { size, lines, cut: true };
  }
  return { size, lines: ['…'], cut: true };
}

/** 2026-12-24 by the clock of the computer; toISOString() still says yesterday after midnight in Türkiye. */
export function localDay(d = new Date()): string {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

/** The direction of a text by its letters: an English description on an Arabic page still reads from the left. */
export function directionOf(text: string): 'rtl' | 'ltr' {
  return /[\u0590-\u08ff]/.test(text) ? 'rtl' : 'ltr';
}
