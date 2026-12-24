/** Which text stands where on a label and how large. Pure, so it is unit-tested without a canvas. */
import { fitText, wrapText } from '../print/text';

export type Font = 'code' | 'bold' | 'text';
export interface LabelRow { kind: 'category' | 'description' | 'package' | 'place' | 'quantity'; text: string }
export interface Line { text: string; font: Font; size: number; y: number }
type Width = (text: string, size: number, font: Font) => number;

/** Smallest letters, in mm: 1.8 mm is about 5 points, still readable from the printer. */
const SMALLEST = 1.8;
const LEADING = 1.25;

function sizes(from: number): number[] {
  const out: number[] = [];
  for (let s = from; s > SMALLEST; s -= 0.2) out.push(Math.round(s * 100) / 100);
  return [...out, SMALLEST];
}

/** Wraps to `max` lines; what is too long ends in an ellipsis. Only for a description, which names no part. */
function shorten(text: string, width: number, max: number, measure: (s: string) => number): string[] {
  const lines = wrapText(text, width, measure);
  if (lines.length <= max) return lines;
  let last = lines[max - 1] ?? '';
  while (last && measure(`${last}…`) > width) last = last.slice(0, -1);
  return max > 0 ? [...lines.slice(0, max - 1), `${last}…`] : [];
}

/** All sizes in mm. The part code and the storage place are complete whenever they fit in any way. */
export function composeLabel(code: string, rows: LabelRow[], box: { width: number; height: number; big: number; small: number }, width: Width): Line[] {
  const out: Line[] = [];
  let y = 0;
  const put = (lines: string[], font: Font, size: number) => {
    for (const text of lines) {
      out.push({ text, font, size, y });
      y += size * LEADING;
    }
  };
  const most = Math.max(1, Math.min(3, Math.floor(box.height / (SMALLEST * LEADING)) - Math.min(1, rows.length)));
  const title = fitText(code, { width: box.width, sizes: sizes(box.big), lines: most }, (s, size) => width(s, size, 'code'));
  put(title.lines, 'code', title.size);

  const fontOf = (row: LabelRow): Font => (row.kind === 'place' ? 'bold' : 'text');
  const plan = (kept: LabelRow[], size: number, describe: number) => kept.map((row) => ({
    row,
    lines: row.kind === 'description' ? shorten(row.text, box.width, describe, (s) => width(s, size, 'text')) : wrapText(row.text, box.width, (s) => width(s, size, fontOf(row))),
  }));
  const fits = (p: ReturnType<typeof plan>, size: number) => y + p.reduce((n, r) => n + r.lines.length, 0) * size * LEADING <= box.height + 1e-6;
  const smallest = SMALLEST;
  const tries: Array<[LabelRow[], number, number]> = [
    ...sizes(box.small).map((size): [LabelRow[], number, number] => [rows, size, 2]),
    [rows, smallest, 1],
    // The least important goes first; the place where the part lies stays.
    ...(['description', 'category', 'package'] as const).map((_, i, order): [LabelRow[], number, number] => [rows.filter((r) => !(order.slice(0, i + 1) as string[]).includes(r.kind)), smallest, 0]),
  ];
  for (const [kept, size, describe] of tries) {
    const p = plan(kept, size, describe);
    if (!fits(p, size)) continue;
    for (const { row, lines } of p) put(lines, fontOf(row), size);
    return out;
  }
  // Not even the place and the count fit: the place gets what is left, cut in the middle, because drawers differ at the end.
  const place = rows.find((r) => r.kind === 'place');
  const left = Math.floor((box.height - y + 1e-6) / (smallest * LEADING));
  if (place && left > 0) put(fitText(place.text, { width: box.width, sizes: [smallest], lines: left }, (s, size) => width(s, size, 'bold')).lines, 'bold', smallest);
  return out;
}
