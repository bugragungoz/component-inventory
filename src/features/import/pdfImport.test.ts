// The PDF import against the order pages printed to PDF (tools/fixtures/print-orders.mjs) and the
// ground truth in test-fixtures/orders/expected.json: every line, its count and its pack size.
import fs from 'node:fs';
import path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it, vi } from 'vitest';
import { guessColumnMap } from '../../domain/importCore';
import { draftFromTable, pieces, totals } from './draft';
import { pagesFromDocument, PdfTimeout, rowsOfMixed, shopFromLinks, withinTime } from './pdf';
import { rowsFromPages, type PdfPage } from './pdfLayout';

const dir = path.resolve(__dirname, '../../../test-fixtures/orders');
const expected = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8')) as Record<string, Array<{ name: string; code: string; qty: number; packSize: number; pieces: number }>>;

async function draftFor(shop: string) {
  const data = new Uint8Array(fs.readFileSync(path.join(dir, 'pdf', `${shop}-order.pdf`)));
  const doc = await getDocument({ data }).promise;
  const pages = await pagesFromDocument(doc as never);
  const { rows, links, mode } = rowsFromPages(pages);
  const site = shopFromLinks(links) ?? undefined;
  return { draft: draftFromTable(rows, guessColumnMap(rows), 'pdf', `${shop}.pdf`, site), site, mode };
}

describe.each(['ozdisan', 'motorobit', 'robocombo'])('PDF import of a printed %s order', (shop) => {
  it('finds every line with its count, pack size and pieces', async () => {
    const want = expected[shop]!;
    const { draft, site } = await draftFor(shop);
    expect(site).toBe(shop);
    expect(draft.rows.map((r) => r.units)).toEqual(want.map((w) => w.qty));
    expect(draft.rows.map((r) => r.pack)).toEqual(want.map((w) => w.packSize));
    expect(draft.rows.map(pieces)).toEqual(want.map((w) => w.pieces));
    expect(totals(draft.rows)).toMatchObject({ lines: want.length, pieces: want.reduce((a, w) => a + w.pieces, 0), unreadable: 0 });
    draft.rows.forEach((r, i) => expect(r.name).toContain(want[i]!.name.trim().slice(0, 12)));
  });
});

it('takes the manufacturer code Özdisan prints and never a shop stock code', async () => {
  const oz = (await draftFor('ozdisan')).draft;
  expect(oz.rows.map((r) => r.part_code)).toEqual(expected.ozdisan!.map((w) => w.code));
  const rc = (await draftFor('robocombo')).draft;
  for (const r of rc.rows) expect(r.part_code).not.toMatch(/^\d{6,}$/);
});

describe('a PDF read that never finishes (B17)', () => {
  it('is given up after the time allowed, and the reader is told to stop', async () => {
    vi.useFakeTimers();
    try {
      let stopped = false;
      const read = withinTime((signal) => new Promise<never>(() => signal.addEventListener('abort', () => { stopped = true; })), 45_000);
      const caught = read.catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(44_999);
      expect(stopped).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      const e = await caught;
      expect(e).toBeInstanceOf(PdfTimeout);
      expect((e as PdfTimeout).seconds).toBe(45);
      expect(stopped).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('goes on as long as page after page of a long scan is read', async () => {
    vi.useFakeTimers();
    try {
      const pages = (async (signal: AbortSignal, gotOn: () => void) => {
        for (let p = 0; p < 50; p++) {
          await new Promise((r) => setTimeout(r, 4_000));
          gotOn();
        }
        return signal.aborted;
      });
      const read = withinTime(pages, 120_000).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(200_000);
      expect(await read).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ends at once when the owner stops it', async () => {
    const stop = new AbortController();
    let inner: AbortSignal | undefined;
    const read = withinTime((signal) => { inner = signal; return new Promise(() => {}); }, 60_000, stop.signal);
    stop.abort();
    await expect(read).rejects.toMatchObject({ name: 'AbortError' });
    expect(inner!.aborted).toBe(true);
  });

  it('passes a result or an error through unchanged', async () => {
    await expect(withinTime(async () => 7, 1000)).resolves.toBe(7);
    await expect(withinTime(async () => { throw new Error('bad file'); }, 1000)).rejects.toThrow('bad file');
  });
});

describe('a PDF with pages of text and pages that are pictures', () => {
  const page = (...lines: string[][]): PdfPage => ({
    items: lines.flatMap((cells, i) => cells.map((text, k) => ({ text, x: 40 + 300 * k, y: 100 + 20 * i, w: 6 * text.length, h: 10 }))), links: [],
  });
  const heading = ['Part Code', 'Quantity'];
  const read = (r: ReturnType<typeof rowsOfMixed>) => r.rows.map((row, i) => [Object.values(row)[0], Object.values(row)[1], r.unsure.includes(i)]);

  it('marks only the lines of the pictures', () => {
    const text = [page(heading, ['LM358DR', '5'], ['BC547B', '7']), page()];
    expect(read(rowsOfMixed(text, new Map([[1, page(heading, ['NE555P', '12'], ['BC547B', '7'])]])))).toEqual([['LM358DR', '5', false], ['BC547B', '7', false], ['NE555P', '12', true], ['BC547B', '7', true]]);
  });

  it('loses no line of the text when a picture is laid out in another way', () => {
    const cards = page(['LM358DR Op-Amp'], ['5 Adet'], ['12,50 TL'], [], ['BC547B Transistor'], ['7 Adet'], ['3,50 TL']);
    const alone = rowsFromPages([cards]).rows;
    expect(alone).toHaveLength(2);
    const r = rowsOfMixed([cards, page()], new Map([[1, page(heading, ['NE555P', '12'])]]));
    expect(r.rows.slice(0, 2)).toEqual(alone);
    expect([r.rows.length, r.unsure]).toEqual([3, [2]]);
  });
});
