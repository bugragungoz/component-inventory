/**
 * Opens a printed order or cart page and reads the places of its texts and links. What they mean is
 * worked out in pdfLayout.ts.
 */
import { detectShop } from '@cinv/core';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { RecognizedPage } from '../../api/types';
import { rowsFromPages, type PdfPage, type PdfRows } from './pdfLayout';
import { pageFromScan, SCAN_PIXELS } from './scan';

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

/** Runs `work` with a signal that aborts after `ms`; then rejects with PdfTimeout. The time starts anew when `work` says it got on; `stop` ends it at once. */
export function withinTime<T>(work: (signal: AbortSignal, gotOn: () => void) => Promise<T>, ms: number, stop?: AbortSignal): Promise<T> {
  const ctrl = new AbortController();
  return new Promise<T>((resolve, reject) => {
    if (stop?.aborted) throw stop.reason;
    const start = () => setTimeout(() => {
      ctrl.abort();
      reject(new PdfTimeout(Math.round(ms / 1000)));
    }, ms);
    let timer = start();
    stop?.addEventListener('abort', () => {
      clearTimeout(timer);
      ctrl.abort();
      reject(stop.reason);
    }, { signal: ctrl.signal });
    const gotOn = () => {
      clearTimeout(timer);
      if (!ctrl.signal.aborted) timer = start();
    };
    work(ctrl.signal, gotOn).then(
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

/** How long one page of a scan may take. Fifty pages take minutes, and that is no reason to give up. */
const SCAN_PAGE_MS = 120_000;

type Recognize = (png: Uint8Array) => Promise<RecognizedPage>;

function isBlank(canvas: HTMLCanvasElement): boolean {
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  return new Uint32Array(data.buffer).every((pixel) => pixel === 0xffffffff);
}

/** Draws pages that have no text and hands on what `read` finds on them; null for a page with nothing on it. */
async function readPictures(bytes: Uint8Array, places: number[], read: (png: Uint8Array) => Promise<PdfPage>, found: (place: number, page: PdfPage | null) => void, signal: AbortSignal): Promise<void> {
  const { openPdf } = await import('../projects/pdfjs');
  const doc = await openPdf(bytes.slice(), signal);
  try {
    for (const at of places) {
      if (signal.aborted) return;
      const page = await doc.getPage(at + 1);
      const { width, height } = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: SCAN_PIXELS / Math.max(width, height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport, background: '#fff' }).promise;
      page.cleanup();
      if (isBlank(canvas)) {
        found(at, null);
        continue;
      }
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
      if (blob) found(at, await read(new Uint8Array(await blob.arrayBuffer())));
    }
  } finally {
    void doc.loadingTask.destroy();
  }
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

export interface ReadPdf extends PdfRows {
  /** False for a scan or a photo whose text could not be recognized. */
  hasText: boolean;
  /** The text of the whole PDF was recognized from pictures, so every line is `unsure`. */
  scanned: boolean;
  /** Pages (from 1) that are pictures: those between pages with text whose text was recognized, and those where none was. */
  pictures: { read: number[]; unread: number[] };
  shop: string | null;
}

const hasItems = (p: PdfPage | null | undefined) => !!p?.items.length;

/**
 * The rows of a PDF with pages of text and pages that are pictures. A line that the pages of text do
 * not give by themselves comes from a picture and is `unsure`; none that they do give gets lost.
 */
export function rowsOfMixed(text: PdfPage[], recognized: ReadonlyMap<number, PdfPage>): PdfRows {
  const alone = rowsFromPages(text);
  const all = rowsFromPages(text.map((p, i) => recognized.get(i) ?? p));
  const left = alone.rows.map((r) => JSON.stringify(r));
  const added = all.rows.flatMap((r, i) => {
    const at = left.indexOf(JSON.stringify(r));
    if (at < 0) return [i];
    left.splice(at, 1);
    return [];
  });
  if (!left.length) return { ...all, unsure: [...new Set([...all.unsure, ...added])].sort((a, b) => a - b) };
  const other = rowsFromPages([...recognized.values()]);
  return {
    ...alone,
    rows: [...alone.rows, ...other.rows],
    skipped: [...alone.skipped, ...other.skipped],
    unsure: [...alone.unsure, ...other.rows.map((_, i) => alone.rows.length + i)],
  };
}

/** The parts of a PDF and the shop it was printed from. Pages that are pictures are read with `recognize`, when there is one. */
export async function readPdf(bytes: Uint8Array, recognize?: Recognize, stop?: AbortSignal): Promise<ReadPdf> {
  const text = await withinTime((signal) => pagesOf(bytes, signal), PDF_READ_MS, stop);
  const places = text.flatMap((p, i) => (hasItems(p) ? [] : [i]));
  const mixed = places.length < text.length;
  const seen = new Map<number, PdfPage | null>();
  if (recognize && places.length) {
    const nothing: PdfPage = { items: [], links: [] };
    const readOne = (png: Uint8Array) => recognize(png).then(pageFromScan).catch((e: unknown) => {
      // The pages with text are read already; the review names the others.
      if (mixed) return nothing;
      throw e;
    });
    try {
      await withinTime((signal, gotOn) => readPictures(bytes, places, readOne, (at, page) => {
        seen.set(at, page);
        gotOn();
      }, signal), SCAN_PAGE_MS, stop);
    } catch (e) {
      if (!mixed || stop?.aborted) throw e;
    }
  }
  const recognized = new Map([...seen].flatMap(([at, page]) => (page && hasItems(page) ? [[at, page] as const] : [])));
  const scanned = !mixed && recognized.size > 0;
  const read = mixed ? rowsOfMixed(text, recognized) : rowsFromPages(text.map((p, i) => recognized.get(i) ?? p));
  const pages = (list: number[]) => list.map((at) => at + 1);
  return {
    ...read, unsure: scanned ? read.rows.map((_, i) => i) : read.unsure, hasText: mixed || recognized.size > 0, scanned,
    pictures: { read: mixed ? pages([...recognized.keys()]) : [], unread: pages(places.filter((at) => seen.get(at) !== null && !recognized.has(at))) },
    shop: shopFromLinks(read.links),
  };
}
