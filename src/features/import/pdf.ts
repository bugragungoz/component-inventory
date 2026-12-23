/**
 * Opens a printed order or cart page and reads the places of its texts and links. What they mean is
 * worked out in pdfLayout.ts.
 */
import { detectShop } from '@cinv/core';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { rowsFromPages, type PdfPage, type PdfRows } from './pdfLayout';

export type { PdfRows } from './pdfLayout';

/** The shop a printed page came from, by its product links. */
export function shopFromLinks(links: string[]): string | null {
  for (const l of links) {
    try {
      const s = detectShop(new URL(l).hostname);
      if (s) return s.id;
    } catch {
      /* not a URL */
    }
  }
  return null;
}

/** How long reading a PDF may take before it is given up and reported (B17: a stuck read showed nothing). */
export const PDF_READ_MS = 45_000;

/** A PDF that was not read within the time allowed. */
export class PdfTimeout extends Error {
  constructor(public readonly seconds: number) {
    super(`the PDF was not read within ${seconds} s`);
  }
}

/** Runs `work` with a signal that aborts after `ms`; then rejects with PdfTimeout. */
export function withinTime<T>(work: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const ctrl = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      ctrl.abort();
      reject(new PdfTimeout(Math.round(ms / 1000)));
    }, ms);
    work(ctrl.signal).then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e: unknown) => { clearTimeout(timer); reject(e); },
    );
  });
}

/** The texts and links of every page of an open document, with places counted from the top left corner as the page is shown. */
export async function pagesFromDocument(doc: PDFDocumentProxy, signal?: AbortSignal): Promise<PdfPage[]> {
  const pages: PdfPage[] = [];
  for (let p = 1; p <= doc.numPages && !signal?.aborted; p++) {
    const page = await doc.getPage(p);
    const [a, b, c, d, e, f] = page.getViewport({ scale: 1 }).transform as [number, number, number, number, number, number];
    const place = (x: number, y: number) => ({ x: a * x + c * y + e, y: b * x + d * y + f });
    const content = await page.getTextContent();
    const items = content.items.flatMap((it) => {
      if (!('str' in it) || !it.str.trim()) return [];
      const t = it.transform as number[];
      const at = place(t[4]!, t[5]!);
      const along = { x: a * t[0]! + c * t[1]!, y: b * t[0]! + d * t[1]! };
      if (Math.abs(along.y) > Math.abs(along.x)) return []; // text that runs up or down the page
      return [{ text: it.str.replace(/\s+/g, ' ').trim(), x: at.x, y: at.y, w: it.width, h: Math.hypot(t[2]!, t[3]!) || it.height || 9 }];
    });
    const annotations = (await page.getAnnotations()) as Array<{ subtype?: string; url?: string; rect?: number[] }>;
    const links = annotations.flatMap((l) => {
      if (l.subtype !== 'Link' || !l.url || !/^https?:\/\//i.test(l.url) || !l.rect) return [];
      const from = place(l.rect[0]!, l.rect[1]!);
      const to = place(l.rect[2]!, l.rect[3]!);
      return [{ url: l.url, x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) }];
    });
    pages.push({ items, links });
    page.cleanup();
  }
  return pages;
}

async function pagesOf(bytes: Uint8Array, signal: AbortSignal): Promise<PdfPage[]> {
  const { openPdf } = await import('../projects/pdfjs');
  const doc = await openPdf(bytes.slice(), signal);
  signal.addEventListener('abort', () => void doc.loadingTask.destroy(), { once: true });
  try {
    return await pagesFromDocument(doc, signal);
  } finally {
    void doc.loadingTask.destroy();
  }
}

/** The parts of a PDF and the shop it was printed from. `hasText` is false for a scan or a photo. */
export async function readPdf(bytes: Uint8Array): Promise<PdfRows & { hasText: boolean; shop: string | null }> {
  const pages = await withinTime((signal) => pagesOf(bytes, signal), PDF_READ_MS);
  const read = rowsFromPages(pages);
  return { ...read, hasText: pages.some((p) => p.items.length > 0), shop: shopFromLinks(read.links) };
}
