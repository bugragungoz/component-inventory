/**
 * The inventory as a printable PDF list. Pages are drawn on a canvas and placed as images, so every
 * UI language prints correctly (the PDF's built-in fonts only cover Western European letters).
 */
import type { Component } from '../../api/types';
import { formatDateTime, formatNumber, t } from '../../i18n';
import { categoryOf } from '../../state/inventory';
import { categoryLabel, fieldLabel, subcategoryLabel } from '../inventory/labels';
import { appVersion } from '../shell/StatusBar';
import { directionOf, wrapText } from '../print/text';

const PX_PER_MM = 6;
const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 12;
export const LINE_MM = 3.6;
/** Space above and below the lines of a row together. */
const PAD_MM = 2.6;
const TITLE_MM = 18;
const LETTER_MM = 2.8;
const INK = 'black';
const PAPER = 'white';

interface Col { key: string; width: number; get: (c: Component) => string; end?: boolean; mono?: boolean }

export function pdfColumns(withPlace: boolean): Col[] {
  const cols: Col[] = [
    { key: 'part_code', width: 38, get: (c) => c.part_code, mono: true },
    { key: 'category', width: 30, get: (c) => [categoryLabel(categoryOf(c)), c.subcategory ? subcategoryLabel(c.subcategory) : ''].filter(Boolean).join(' / ') },
    { key: 'quantity', width: 20, get: (c) => formatNumber(c.quantity), end: true, mono: true },
    { key: 'package', width: 20, get: (c) => c.package, mono: true },
    { key: 'description', width: 0, get: (c) => c.description },
  ];
  if (withPlace) cols.push({ key: 'location', width: 26, get: (c) => c.location });
  const fixed = cols.reduce((a, c) => a + c.width, 0);
  cols.find((c) => c.key === 'description')!.width = PAGE_W - MARGIN * 2 - fixed;
  return cols;
}

/** One part: the lines of every column. */
export type Row = string[][];
const lineCount = (row: Row) => Math.max(1, ...row.map((c) => c.length));
const rowHeight = (row: Row) => lineCount(row) * LINE_MM + PAD_MM;

/** Rows to pages of `firstRoom` and then `room` mm. A row that is longer than a page goes on on the next one. */
export function paginate(rows: Row[], firstRoom: number, room: number): Row[][] {
  const pages: Row[][] = [[]];
  let left = firstRoom;
  const most = Math.floor((room - PAD_MM) / LINE_MM);
  for (const row of rows) {
    for (let from = 0; from < lineCount(row); from += most) {
      const piece = lineCount(row) > most ? row.map((c) => c.slice(from, from + most)) : row;
      if (rowHeight(piece) > left) {
        pages.push([]);
        left = room;
      }
      pages.at(-1)!.push(piece);
      left -= rowHeight(piece);
    }
  }
  return pages;
}

const mm = (v: number) => v * PX_PER_MM;

function fonts() {
  const css = getComputedStyle(document.documentElement);
  const ui = css.getPropertyValue('--font-ui') || 'sans-serif';
  const mono = css.getPropertyValue('--font-mono') || 'monospace';
  return { ui, cell: (c: Col) => `400 ${mm(LETTER_MM)}px ${c.mono ? mono : ui}`, head: `600 ${mm(LETTER_MM)}px ${ui}` };
}

function wrapper(font: (c: Col) => string): (c: Col, text: string) => string[] {
  const ctx = document.createElement('canvas').getContext('2d')!;
  return (c, text) => {
    ctx.font = font(c);
    return wrapText(text, mm(c.width - 2), (s) => ctx.measureText(s).width);
  };
}

/** Who made the app; can be left out in the settings. The name of the app cannot (docs/design/desktop-ui). */
const SIGNATURE = 'bugra, github.com/bugragungoz';

function drawPage(rows: Row[], head: Row, cols: Col[], page: number, pages: number, title: string, signed: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = mm(PAGE_W);
  canvas.height = mm(PAGE_H);
  const ctx = canvas.getContext('2d')!;
  const font = fonts();
  const rtl = document.documentElement.dir === 'rtl';
  /** Text at `x` mm from the side where reading starts; the whole page is mirrored for Arabic. */
  const put = (text: string, x: number, y: number, end = false) => {
    // The start is left on a page read from the left, and right on a mirrored one.
    ctx.textAlign = end === rtl ? 'left' : 'right';
    ctx.direction = directionOf(text);
    ctx.fillText(text, mm(rtl ? PAGE_W - x : x), mm(y));
  };
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = INK;
  ctx.textBaseline = 'middle';
  let y = MARGIN;
  if (page === 0) {
    ctx.font = `600 ${mm(6)}px ${font.ui}`;
    put(title, MARGIN, y + 4);
    ctx.font = `400 ${mm(3)}px ${font.ui}`;
    ctx.globalAlpha = 0.7;
    put(`${t('app.name')}, ${formatDateTime(new Date())}`, MARGIN, y + 11);
    ctx.globalAlpha = 1;
    y += TITLE_MM;
  }
  const cells = (row: Row, fontOf: (c: Col) => string) => {
    let x = MARGIN;
    cols.forEach((c, i) => {
      ctx.font = fontOf(c);
      // Numbers end at their right edge in every language, so that ones stand under ones.
      const end = !!c.end && !rtl;
      row[i]!.forEach((line, n) => put(line, end ? x + c.width - 2 : x, y + (PAD_MM + LINE_MM) / 2 + n * LINE_MM, end));
      x += c.width;
    });
    y += rowHeight(row);
  };
  cells(head, () => font.head);
  ctx.fillRect(mm(MARGIN), mm(y), mm(PAGE_W - MARGIN * 2), Math.max(1, mm(0.3)));
  rows.forEach((row, i) => {
    if (i % 2 === 1) {
      ctx.globalAlpha = 0.06;
      ctx.fillRect(mm(MARGIN), mm(y), mm(PAGE_W - MARGIN * 2), mm(rowHeight(row)));
      ctx.globalAlpha = 1;
    }
    cells(row, font.cell);
  });
  ctx.font = `400 ${mm(2.6)}px ${font.ui}`;
  ctx.globalAlpha = 0.7;
  if (signed) put(SIGNATURE, MARGIN, PAGE_H - MARGIN / 2);
  put(t('export.pdfPage', { page: page + 1, pages }), PAGE_W - MARGIN, PAGE_H - MARGIN / 2, true);
  ctx.globalAlpha = 1;
  return canvas;
}

export async function buildInventoryPdf(parts: Component[], { withPlace, signed }: { withPlace: boolean; signed: boolean }, onProgress?: (done: number, total: number) => void): Promise<Uint8Array> {
  await document.fonts?.ready;
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const cols = pdfColumns(withPlace);
  const font = fonts();
  const cell = wrapper(font.cell);
  const head = cols.map((c) => wrapper(() => font.head)(c, fieldLabel(c.key)));
  const room = PAGE_H - MARGIN * 2 - rowHeight(head);
  const pages = paginate(parts.map((p) => cols.map((c) => cell(c, c.get(p) || ''))), room - TITLE_MM, room);
  const title = t('export.pdfTitle', { count: parts.length });
  doc.setProperties({ title, creator: `${t('app.name')} ${appVersion.value ?? ''}`.trim(), author: 'bugra' });
  for (let i = 0; i < pages.length; i++) {
    if (i) doc.addPage('a4');
    const canvas = drawPage(pages[i]!, head, cols, i, pages.length, title, signed);
    doc.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, PAGE_W, PAGE_H, undefined, 'FAST');
    onProgress?.(i + 1, pages.length);
    await new Promise((r) => setTimeout(r, 0));
  }
  return new Uint8Array(doc.output('arraybuffer'));
}
