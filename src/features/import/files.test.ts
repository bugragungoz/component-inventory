// Whole files through readFile: what a CSV, Excel or JSON file gives on the review screen, and what
// an import of it writes.
import { describe, expect, it } from 'vitest';
import type { Draft } from './draft';
import { toImportRows, totals } from './draft';
import { readFile } from './sources';

const csv = (text: string, name = 'list.csv') => readFile(name, new TextEncoder().encode(text));

/** Codes and pieces as they are written, e.g. "LM358=5". */
const written = (d: Draft) => toImportRows(d.rows).map((r) => `${r.part_code}=${r.quantity}`);

describe('column names', () => {
  it('reads a Turkish file with upper-case names', async () => {
    expect(written(await csv('PARÇA KODU;AÇIKLAMA;MİKTAR\nLM358;opamp;250\n'))).toEqual(['LM358=250']);
    expect(written(await csv('SİPARİŞ KODU;SİPARİŞ ADEDİ;BİRİM FİYAT\nLM358;5;0,45\n'))).toEqual(['LM358=5']);
  });

  it('reads a German file', async () => {
    const d = await csv('Teilecode;Menge;Beschreibung\nLM358N;5;Doppel-OPV\n10K;100;Widerstand\n');
    expect(written(d)).toEqual(['LM358N=5', '10K=100']);
    expect(d.rows[0]).toMatchObject({ name: 'Doppel-OPV' });
  });

  it('reads the names the Turkish screen shows for the place and the maker number', async () => {
    const [row] = toImportRows((await csv('Parça kodu;Adet;Saklama yeri;Üretici parça numarası\n10K;100;Kutu 1;RC0805FR-0710KL\n')).rows);
    expect(row).toMatchObject({ quantity: 100, location: 'Kutu 1', mpn: 'RC0805FR-0710KL' });
  });

  it('reads value, tolerance and power', async () => {
    const [row] = toImportRows((await csv('Part Code;Quantity;Value;Tolerance;Power (W)\nR-10K;5;10k;1%;0,25\n')).rows);
    expect(row).toMatchObject({ resistance: '10k', tolerance: '1%', power_rating: 0.25 });
    expect(totals((await csv('Part Code;Quantity;Value\nR-10K;5;10k\n')).rows)).toMatchObject({ lines: 1, pieces: 5 });
  });
});

describe('the count column', () => {
  it('is what was ordered, never the stock of the shop or the money', async () => {
    expect(written(await csv('Ürün Kodu;Stok Miktarı;Sipariş Adedi\nLM358;25000;5\nNE555;;10\n'))).toEqual(['LM358=5', 'NE555=10']);
    expect(written(await csv('Part Code,Amount,Qty\nLM358,12.50,5\nNE555,40.00,10\n'))).toEqual(['LM358=5', 'NE555=10']);
  });

  it('is one column for the whole list: an empty count is not filled from another column', async () => {
    const d = await csv('Ürün Kodu;Stok Miktarı;Sipariş Adedi\nLM358;25000;\nNE555;30;10\n');
    expect(d.rows.map((r) => r.units)).toEqual([null, 10]);
    expect(d.rows[1]!.why).toContainEqual({ code: 'read-from', column: 'Sipariş Adedi' });
  });

  it('is not a column without a single value', async () => {
    expect(written(await csv('Ürün Kodu;Sipariş Adedi;Stok Adedi\nLM358;;12\nNE555;;7\n'))).toEqual(['LM358=12', 'NE555=7']);
  });
});
