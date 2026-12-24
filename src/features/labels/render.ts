/** Draws one label on a canvas and builds the PDF. Print output is black on white. */
import type { Component } from '../../api/types';
import { formatNumber } from '../../i18n';
import { categoryOf } from '../../state/inventory';
import { categoryLabel, subcategoryLabel } from '../inventory/labels';
import { directionOf } from '../print/text';
import { composeLabel, type Font, type LabelRow } from './compose';
import { placeLabels, type LabelSheet } from './layout';

export interface LabelOptions {
  sheet: LabelSheet;
  copies: number;
  skip: number;
  showCategory: boolean;
  showPlace: boolean;
  showQuantity: boolean;
  showPackage: boolean;
  showDescription: boolean;
  qr: boolean;
}

const PX_PER_MM = 12;
const INK = 'black';
const PAPER = 'white';

async function qrCanvas(text: string, size: number): Promise<HTMLCanvasElement | null> {
  try {
    const QR = (await import('qrcode')).default;
    const c = document.createElement('canvas');
    await QR.toCanvas(c, text, { width: size, margin: 0, errorCorrectionLevel: 'M', color: { dark: '#000000ff', light: '#ffffffff' } });
    return c;
  } catch {
    return null;
  }
}

export async function drawLabel(c: Component, opt: LabelOptions, labels: { qty: string; place: string; pkg: string }): Promise<HTMLCanvasElement> {
  const { labelW, labelH } = opt.sheet;
  const W = Math.round(labelW * PX_PER_MM);
  const H = Math.round(labelH * PX_PER_MM);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  const pad = 2.2 * PX_PER_MM;
  const qrSize = opt.qr ? Math.min(H - pad * 2, 22 * PX_PER_MM) : 0;
  if (opt.qr) {
    const q = await qrCanvas(c.part_code, Math.round(qrSize));
    if (q) ctx.drawImage(q, W - pad - qrSize, (H - qrSize) / 2, qrSize, qrSize);
  }
  const css = getComputedStyle(document.documentElement);
  const ui = css.getPropertyValue('--font-ui') || 'sans-serif';
  const mono = css.getPropertyValue('--font-mono') || 'monospace';
  const font = (of: Font, size: number) => `${of === 'text' ? 400 : 600} ${size * PX_PER_MM}px ${of === 'code' ? mono : ui}`;
  // In Arabic a value in Latin letters keeps its own direction inside the sentence.
  const named = (name: string, value: string) => `${name}: \u2068${value}\u2069`;
  const rows: LabelRow[] = [
    { kind: 'category', text: opt.showCategory ? [categoryLabel(categoryOf(c)), c.subcategory ? subcategoryLabel(c.subcategory) : ''].filter(Boolean).join(' / ') : '' },
    { kind: 'description', text: opt.showDescription ? c.description : '' },
    { kind: 'package', text: opt.showPackage && c.package ? named(labels.pkg, c.package) : '' },
    { kind: 'place', text: opt.showPlace && c.location ? named(labels.place, c.location) : '' },
    { kind: 'quantity', text: opt.showQuantity ? named(labels.qty, formatNumber(c.quantity)) : '' },
  ];
  const box = {
    width: (W - pad * 2 - (qrSize ? qrSize + pad : 0)) / PX_PER_MM,
    height: (H - pad * 1.6) / PX_PER_MM,
    big: Math.min(5.2, labelH / 6),
    small: Math.min(3, labelH / 10),
  };
  const lines = composeLabel(c.part_code, rows.filter((r) => r.text), box, (text, size, of) => {
    ctx.font = font(of, size);
    return ctx.measureText(text).width / PX_PER_MM;
  });
  const rtl = document.documentElement.dir === 'rtl';
  ctx.fillStyle = INK;
  ctx.textBaseline = 'top';
  ctx.textAlign = rtl ? 'right' : 'left';
  for (const l of lines) {
    ctx.font = font(l.font, l.size);
    ctx.direction = directionOf(l.text);
    ctx.fillText(l.text, rtl ? pad + box.width * PX_PER_MM : pad, pad + l.y * PX_PER_MM);
  }
  ctx.strokeStyle = INK;
  ctx.globalAlpha = 0.25;
  ctx.lineWidth = Math.max(1, 0.2 * PX_PER_MM);
  ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, W - ctx.lineWidth, H - ctx.lineWidth);
  ctx.globalAlpha = 1;
  return canvas;
}

/** The PDF, or null when `signal` stopped it. Long jobs let the window breathe after every label. */
export async function buildLabelPdf(
  parts: Component[],
  opt: LabelOptions,
  labels: { qty: string; place: string; pkg: string },
  job: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {},
): Promise<Uint8Array | null> {
  await document.fonts?.ready;
  const { jsPDF } = await import('jspdf');
  const s = opt.sheet;
  const doc = new jsPDF({ unit: 'mm', format: [s.pageW, s.pageH], orientation: s.pageW > s.pageH ? 'landscape' : 'portrait' });
  const placed = placeLabels(s, parts.length * opt.copies, opt.skip);
  let page = 0;
  let url = '';
  for (const pl of placed) {
    if (pl.page > page) {
      doc.addPage([s.pageW, s.pageH], s.pageW > s.pageH ? 'landscape' : 'portrait');
      page = pl.page;
    }
    // The copies of a part follow each other, and the alias stores their picture once.
    const part = parts[Math.floor(pl.index / opt.copies)]!;
    if (pl.index % opt.copies === 0) {
      job.onProgress?.(pl.index, placed.length);
      await new Promise((r) => setTimeout(r, 0));
      if (job.signal?.aborted) return null;
      url = (await drawLabel(part, opt, labels)).toDataURL('image/png');
    }
    doc.addImage(url, 'PNG', pl.x, pl.y, s.labelW, s.labelH, `part-${part.id}`, 'FAST');
  }
  job.onProgress?.(placed.length, placed.length);
  return new Uint8Array(doc.output('arraybuffer'));
}
