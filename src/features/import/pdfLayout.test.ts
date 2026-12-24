// The PDF reader against made-up orders printed in many layouts (tools/fixtures/print-layouts.mjs):
// the count of every line, and never a wrong count that nobody is told about.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseWholeQuantity } from '../../domain/number';
import { rowsFromPages, type PdfItem, type PdfPage } from './pdfLayout';

type Place = [string, number, number, number, number];
interface Printed { name: string; lines: Array<[string, number]>; pages: Array<{ items: Place[]; links: Place[] }> }

const file = path.resolve(__dirname, '../../../test-fixtures/orders/layouts.json');
const orders = JSON.parse(fs.readFileSync(file, 'utf8')) as Printed[];

const pagesOf = (o: Printed): PdfPage[] => o.pages.map((p) => ({
  items: p.items.map(([text, x, y, w, h]) => ({ text, x, y, w, h })),
  links: p.links.map(([url, x, y, w, h]) => ({ url, x, y, w, h })),
}));

function read(o: Printed) {
  const r = rowsFromPages(pagesOf(o));
  const lines = r.rows.map((row) => {
    const texts = Object.entries(row).filter(([k]) => k !== 'Link').map(([, v]) => v);
    const count = Object.entries(row).find(([k]) => /^(?:adet|miktar|qty|menge|quantity)/i.test(k))?.[1];
    // A code cut at the end of a line is put together again before it is compared.
    return [/K\d+Z\d+(?:B\/2|-T|A)?/.exec(texts.join(' ').replace(/([-/])\s+/g, '$1'))?.[0] ?? '', parseWholeQuantity(count)];
  });
  return { ...r, lines };
}

describe('orders printed in many layouts', () => {
  it.each(orders.map((o) => [o.name, o] as const))('%s', (_, o) => {
    const r = read(o);
    expect([...r.lines].sort()).toEqual([...o.lines].sort());
    expect(r.skipped).toEqual([]);
  });
});

/** A page from lines of [x, text] at a 10 point font. */
const page = (...lines: Array<[number, Array<[number, string]>]>): PdfPage => ({
  items: lines.flatMap(([y, cells]) => cells.map(([x, text]): PdfItem => ({ text, x, y, w: text.length * 5, h: 10 }))),
  links: [],
});

describe('what cannot be read is said', () => {
  it('names the lines of a table whose counts are missing', () => {
    const r = rowsFromPages([page(
      [100, [[30, 'Ürün Kodu'], [150, 'Ürün Adı'], [350, 'Adet'], [420, 'Birim Fiyat']]],
      [120, [[30, 'LM358DR'], [150, 'Çift Opamp'], [420, '3,50 TL']]],
      [140, [[30, 'NE555P'], [150, 'Zamanlayıcı'], [420, '4,25 TL']]],
    )]);
    expect(r.rows).toEqual([]);
    expect(r.skipped).toHaveLength(2);
  });

  it('marks a row whose count does not agree with its prices', () => {
    const row = (y: number, code: string, n: string, total: string): [number, Array<[number, string]>] => [y, [[30, code], [250, n], [320, '2,00 TL'], [420, total]]];
    const r = rowsFromPages([page(
      [100, [[30, 'Ürün Kodu'], [250, 'Adet'], [320, 'Birim Fiyat'], [420, 'Tutar']]],
      row(120, 'AAA1', '5', '10,00 TL'), row(140, 'BBB2', '3', '6,00 TL'), row(160, 'CCC3', '1', '8,00 TL'), row(180, 'DDD4', '7', '14,00 TL'),
    )]);
    expect(r.rows).toHaveLength(4);
    expect(r.unsure).toEqual([2]);
  });

  it('joins a code that was broken at a hyphen, and marks one that was broken elsewhere', () => {
    const r = rowsFromPages([page(
      [100, [[30, 'Artikel-Nr.'], [150, 'Bezeichnung'], [320, 'Menge'], [420, 'Einzelpreis']]],
      [120, [[30, 'RC0805FR-'], [150, 'Widerstand'], [320, '100 Stk'], [420, '0,01 €']]],
      [131, [[30, '0710KL']]],
      [160, [[30, 'GRM188R71H'], [150, 'Kondensator'], [320, '5 Stk'], [420, '0,02 €']]],
      [171, [[30, '104KA93D']]],
      [200, [[30, 'NE555P'], [150, 'Timer'], [320, '2 Stk'], [420, '0,30 €']]],
    )]);
    expect(r.rows.map((x) => [x['Artikel-Nr.'], x.Menge])).toEqual([['RC0805FR-0710KL', '100 Stk'], ['GRM188R71H 104KA93D', '5 Stk'], ['NE555P', '2 Stk']]);
    expect(r.unsure).toEqual([1]);
  });

  it('never takes a total for a part', () => {
    const r = rowsFromPages([page(
      [100, [[30, 'Ürün Kodu'], [250, 'Adet'], [320, 'Tutar']]],
      [120, [[30, 'LM358DR'], [250, '5'], [320, '10,00 TL']]],
      [140, [[30, 'Toplam Adet'], [250, '5'], [320, '10,00 TL']]],
    )]);
    expect(r.rows.map((x) => x.Adet)).toEqual(['5']);
  });
});
