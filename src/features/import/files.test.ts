// Whole files through readFile: what a CSV, Excel or JSON file gives on the review screen, and what
// an import of it writes.
import { describe, expect, it } from 'vitest';
import type { Draft } from './draft';
import { needsLook, toImportRows, totals } from './draft';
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

describe('part codes', () => {
  it("are the ones of the code column, also when the maker's number looks more like one", async () => {
    const d = await csv('Part Code,Quantity,MPN\r\n10K,200,RC0805FR-0710KL\r\nLED kırmızı 5mm,50,WP7113ID\r\nIMP-0007,9,ULN2003AN\r\n8681234567890,3,SRD-05VDC\r\nIMP-0008,0,\r\n');
    expect(written(d)).toEqual(['10K=200', 'LED kırmızı 5mm=50', 'IMP-0007=9', '8681234567890=3', 'IMP-0008=0']);
    expect(toImportRows(d.rows).map((r) => r.mpn)).toEqual(['RC0805FR-0710KL', 'WP7113ID', 'ULN2003AN', 'SRD-05VDC', '']);
  });

  it("come back without the apostrophe the app's CSV export puts before = + - @", async () => {
    const d = await csv("Part Code,Quantity,Notes\r\n'+5V Röle,4,'-5 °C\r\n'-12V modul,2,\r\n'=A1,1,\r\n'@x,1,\r\n'N' tipi,1,\r\n");
    expect(toImportRows(d.rows).map((r) => r.part_code)).toEqual(['+5V Röle', '-12V modul', '=A1', '@x', "'N' tipi"]);
    expect(d.rows[0]!.notes).toBe('-5 °C');
  });

  it('are never an order number: a column that is not read gives nothing', async () => {
    const d = await csv('Sipariş No;Ürün Adı;Adet\nSP100234;LED kırmızı 5mm;50\nSP100234;Jumper kablo dişi;40\n');
    expect(written(d)).toEqual(['LED kırmızı 5mm=50', 'Jumper kablo dişi=40']);
    expect(written(await csv('Fatura No;Müşteri No;Ürün Adı;Adet\nFT2024001;M10023;LED kırmızı 5mm;50\n'))).toEqual(['LED kırmızı 5mm=50']);
  });

  it('say where they came from when there is no code column', async () => {
    const [mpn, name, none] = (await csv('Part Number;Ürün Adı;Adet\n74LS107;Flip-flop;5\n;IRFZ44N Mosfet;2\n;;3\n')).rows;
    expect(mpn).toMatchObject({ part_code: '74LS107', mpn: '74LS107' });
    expect(mpn!.issues).toContainEqual({ code: 'code-from-field', field: 'mpn' });
    expect(needsLook(mpn!)).toBe(false);
    expect(name!.part_code).toBe('IRFZ44N');
    expect(name!.issues).toContainEqual({ code: 'code-from-name' });
    expect(none).toMatchObject({ part_code: '', issues: [{ code: 'no-code' }] });
  });

  it('are not the dash or "N/A" of a list without a code: such lines would be added together', async () => {
    const d = await csv('Part Code;Description;Quantity\n-;Tornavida;1\nN/A;Pense;2\n');
    expect(written(d)).toEqual(['Tornavida=1', 'Pense=2']);
  });
});

describe('the lines of a file', () => {
  it('start below the header, wherever it is', async () => {
    const titled = await csv('Stok Listesi\nPart Code;Quantity;Unit Price\nLM358;5;0,45\nNE555;10;0,30\n');
    expect(written(titled)).toEqual(['LM358=5', 'NE555=10']);
    expect(titled.rows[0]!.unit_price).toBe(0.45);
    expect(titled.skipped).toEqual(['Stok Listesi']);
    expect(written(await csv('\nPart Code;Quantity\nLM358;5\n'))).toEqual(['LM358=5']);
    expect(written(await csv('"Liste, 2026, Ankara";;\n"Kod";"Adet";"Not, uyarı, bilgi"\nLM358;5;a\n'))).toEqual(['LM358=5']);
  });

  it('keep both columns when two have the same name', async () => {
    expect(written(await csv('Kod;Adet;Not;Adet\nLM358;5;a;\n'))).toEqual(['LM358=5']);
    const d = await csv('Part Code;Qty;Unit Price;Qty\nLM358;5;0,45;500\n');
    expect(written(d)).toEqual(['LM358=5']);
    expect(d.table!.columns).toEqual(['Part Code', 'Qty', 'Unit Price', 'Qty (2)']);
  });

  it.each([
    'TOPLAM;15', 'Genel Toplam:;15', 'Toplam Adet;384', 'TOPLAM 15;', ';Ara Toplam;120,50 TL', 'Total;15', 'Summe:;15', 'KDV (%20);12,40 TL', 'Kargo Ücreti;49,90 ₺', 'TOPLAM;3 kalem;15;Hazırlayan: Ali',
  ])('do not make a part of the totals line "%s"', async (line) => {
    const d = await csv(`Parça Kodu;Adet;Not\nLM358;5;\nNE555;10;\n${line}\n`);
    expect(written(d)).toEqual(['LM358=5', 'NE555=10']);
    expect(d.skipped).toEqual([line.split(';').filter(Boolean).join(' | ')]);
  });

  it('keep parts whose name only starts like a total', async () => {
    const d = await csv('Parça Adı;Adet\nToplam Direnç Seti;3\nTOTAL-1234 kondansatör;2\nKargo kutusu;1\n');
    expect(d.rows.map((r) => r.name)).toEqual(['Toplam Direnç Seti', 'TOTAL-1234 kondansatör', 'Kargo kutusu']);
    expect(d.skipped).toEqual([]);
  });

  it('are listed with their text when they give no part', async () => {
    const d = await csv('Part Code;Quantity;Supplier;Unit Price\nLM358;5;;\n;;Özdisan;12,50\n');
    expect(written(d)).toEqual(['LM358=5']);
    expect(d.skipped).toEqual(['Özdisan | 12,50']);
  });

  it('are all there when the file has no header at all', async () => {
    const d = await csv('10K;100\n22K;50\n');
    expect(d.table!.raw).toEqual([{ 'Column 1': '10K', 'Column 2': '100' }, { 'Column 1': '22K', 'Column 2': '50' }]);
    expect(d.skipped).toEqual(['10K | 100', '22K | 50']);
  });

  it('keep the cells beyond the last header', async () => {
    const d = await csv('Kod;Adet\nLM358;5;Kutu 3\nNE555;2;;\n');
    expect(d.table!.columns).toEqual(['Kod', 'Adet', 'Column 3']);
    expect(d.table!.raw[0]!['Column 3']).toBe('Kutu 3');
  });

  it('are read from UTF-16 text, with or without a byte order mark', async () => {
    const text = 'Parça Kodu\tAdet\r\nLM358\t5\r\n';
    const le = new Uint8Array(new Uint16Array([...text].map((c) => c.charCodeAt(0))).buffer);
    const be = le.map((_, i) => le[i ^ 1]!);
    for (const bytes of [Uint8Array.of(0xff, 0xfe, ...le), Uint8Array.of(0xfe, 0xff, ...be), le, be]) expect(written(await readFile('list.txt', bytes))).toEqual(['LM358=5']);
  });
});
