// Whole files through readFile: what a CSV, Excel or JSON file gives on the review screen, and what
// an import of it writes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { api } from '../../api/commands';
import type { CustomColumn, LibraryPart } from '../../api/types';
import { customColumns } from '../../state/inventory';
import type { Draft } from './draft';
import { needsLook, totals } from './draft';
import { toImportRows } from './plan';
import { changeLines, pendingDraft, readFile, remap, switchSheet } from './sources';

const csv = (text: string, name = 'list.csv') => readFile(name, new TextEncoder().encode(text));

/** Codes and pieces as they are written, e.g. "LM358=5". */
const written = (d: Draft) => toImportRows(d.rows).map((r) => `${r.part_code}=${r.quantity}`);

/** The draft on the review screen. */
const open = () => pendingDraft.value!;

afterEach(() => {
  vi.restoreAllMocks();
  pendingDraft.value = null;
  customColumns.value = [];
});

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
    expect(d.table!.tables[0]!.rows).toEqual([{ 'Column 1': '10K', 'Column 2': '100' }, { 'Column 1': '22K', 'Column 2': '50' }]);
    expect(d.skipped).toEqual(['10K | 100', '22K | 50']);
  });

  it('keep the cells beyond the last header', async () => {
    const d = await csv('Kod;Adet\nLM358;5;Kutu 3\nNE555;2;;\n');
    expect(d.table!.columns).toEqual(['Kod', 'Adet', 'Column 3']);
    expect(d.table!.tables[0]!.rows[0]!['Column 3']).toBe('Kutu 3');
  });

  it('are read from UTF-16 text, with or without a byte order mark', async () => {
    const text = 'Parça Kodu\tAdet\r\nLM358\t5\r\n';
    const le = new Uint8Array(new Uint16Array([...text].map((c) => c.charCodeAt(0))).buffer);
    const be = le.map((_, i) => le[i ^ 1]!);
    for (const bytes of [Uint8Array.of(0xff, 0xfe, ...le), Uint8Array.of(0xfe, 0xff, ...be), le, be]) expect(written(await readFile('list.txt', bytes))).toEqual(['LM358=5']);
  });
});

type Cell = string | number | boolean | null | { v: string | number; z: string };

/** A workbook as Excel writes it: numbers with their format, sheets that may be hidden. */
function workbook(sheets: Array<{ name: string; rows: Cell[][]; hidden?: boolean }>): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(s.rows.map((r) => r.map((c) => (c && typeof c === 'object' ? c.v : c))));
    s.rows.forEach((r, i) => r.forEach((c, j) => {
      if (c && typeof c === 'object') (ws[XLSX.utils.encode_cell({ r: i, c: j })] as XLSX.CellObject).z = c.z;
    }));
    XLSX.utils.book_append_sheet(wb, ws, s.name);
  }
  wb.Workbook = { Sheets: sheets.map((s) => ({ name: s.name, Hidden: s.hidden ? 1 : 0 })) };
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}
const xlsx = (sheets: Parameters<typeof workbook>[0]) => readFile('list.xlsx', workbook(sheets));

describe('numbers in Excel', () => {
  it('are read as numbers, whatever the format shows', async () => {
    const d = await xlsx([{ name: 'S', rows: [
      ['Part Code', 'Quantity', 'Unit Price', 'Max voltage'],
      ['LM358', { v: 5, z: '0.000' }, { v: 1234.5, z: '#,##0.00 "TL"' }, 32],
      ['NE555', { v: 5000, z: '#,##0' }, 0.125, 1.5],
      ['Vida M3', { v: 12, z: '0 "adet"' }, null, null],
      ['Vida M4', 0.1 * 30, 1e-7, null],
      ['Kablo', 1.234, null, null],
    ] }]);
    expect(d.rows.map((r) => r.units)).toEqual([5, 5000, 12, 3, 1]);
    expect(d.rows[4]!.issues).toContainEqual({ code: 'not-whole', raw: '1.234' });
    expect(d.rows.map((r) => r.unit_price)).toEqual([1234.5, 0.125, null, 1e-7, null]);
    expect(d.rows.map((r) => r.voltage_max)).toEqual([32, 1.5, null, null, null]);
  });

  it('keep every digit of a code, and the zeros the format shows', async () => {
    const d = await xlsx([{ name: 'S', rows: [
      ['Barkod', 'Adet'],
      [8681234567890, 3], [868123456789, 2], [{ v: 402, z: '00000' }, 7], [{ v: 10, z: '0"K"' }, 100], [7805, 4],
    ] }]);
    expect(written(d)).toEqual(['8681234567890=3', '868123456789=2', '00402=7', '10K=100', '7805=4']);
  });

  it('are no count when the cell shows a date, a percentage or an error', async () => {
    const d = await xlsx([{ name: 'S', rows: [['Part Code', 'Quantity'], ['LM358', { v: 45930, z: 'd mmm' }], ['NE555', { v: 0.2, z: '0%' }]] }]);
    expect(d.rows.map((r) => r.units)).toEqual([null, null]);
  });
});

const EXPORT_HEAD = ['Part Code', 'Category', 'Subcategory', 'Quantity', 'Package', 'Manufacturer', 'MPN', 'Storage Place', 'Supplier', 'V Max', 'I Max', 'Value', 'Tolerance', 'Power (W)', 'Description', 'Datasheet', 'Unit Price', 'Notes', 'Updated At'];

describe('the sheets of a workbook', () => {
  it("of the app's own export are not added up: its first sheet has every part", async () => {
    const d = await xlsx([
      { name: 'Summary', rows: [EXPORT_HEAD, ['LM358', 'ICs', 'Op-Amp', 5, 'DIP-8'], ['10K', 'Resistors', '', 200, '0805']] },
      { name: 'ICs', rows: [['Part Code', 'Subcategory', 'Package', 'Quantity'], ['LM358', 'Op-Amp', 'DIP-8', 5]] },
      { name: 'Resistors', rows: [['Part Code', 'Subcategory', 'Package', 'Quantity'], ['10K', '', '0805', 200]] },
    ]);
    expect(written(d)).toEqual(['LM358=5', '10K=200']);
    expect(d.rows.flatMap((r) => r.issues.map((i) => i.code))).not.toContain('duplicate');
    expect(d.table!.repeats).toEqual(['ICs', 'Resistors']);
    expect(d.skipped).toEqual([]);
  });

  it("of the app's own export that say something else than the first are pointed out", async () => {
    const d = await xlsx([
      { name: 'Summary', rows: [EXPORT_HEAD, ['LM358', 'ICs', 'Op-Amp', 5], ['NE555', 'ICs', 'Timer', 2]] },
      { name: 'ICs', rows: [['Part Code', 'Subcategory', 'Package', 'Quantity'], ['LM358', 'Op-Amp', '', 7], ['NE555', 'Timer', '', 2], ['TL072', 'Op-Amp', 'SO-8', 4]] },
    ]);
    expect(written(d)).toEqual(['LM358=5', 'NE555=2']);
    expect(d.rows[0]!.issues).toContainEqual({ code: 'other-count', sheet: 'ICs', count: '7' });
    expect(d.rows.map(needsLook)).toEqual([true, false]);
    expect(d.skipped).toEqual(['ICs: TL072 | Op-Amp | SO-8 | 4']);
  });

  it('are named, and each can be left out', async () => {
    const both = pendingDraft.value = await xlsx([
      { name: 'Sipariş', rows: [['Parça Kodu', 'Adet'], ['LM358', 5], ['NE555', 1]] },
      { name: 'Depo', rows: [['Parça Kodu', 'Adet', 'Raf'], ['LM358', 25, 'A1']] },
    ]);
    expect(both.table!.tables.map((s) => [s.name, s.on, s.rows.length])).toEqual([['Sipariş', true, 2], ['Depo', true, 1]]);
    expect(both.rows[0]!.issues).toContainEqual({ code: 'on-sheets', sheets: ['Sipariş', 'Depo'] });
    expect(both.rows.map(needsLook)).toEqual([true, false, true]);
    await switchSheet(1, false);
    expect(written(open())).toEqual(['LM358=5', 'NE555=1']);
    expect(open().rows.map(needsLook)).toEqual([false, false]);
    await switchSheet(1, true);
    expect(written(open())).toEqual(['LM358=5', 'NE555=1', 'LM358=25']);
  });

  it('that are hidden are left out, by name', async () => {
    const d = await xlsx([
      { name: 'Liste', rows: [['Parça Kodu', 'Adet'], ['LM358', 5]] },
      { name: 'Eski', rows: [['Parça Kodu', 'Adet'], ['LM358', 900]], hidden: true },
    ]);
    expect(written(d)).toEqual(['LM358=5']);
    expect(d.table!.tables.map((s) => [s.name, s.on, s.hidden])).toEqual([['Liste', true, false], ['Eski', false, true]]);
  });

  it('without a known column name open with their columns not read', async () => {
    const d = await xlsx([
      { name: 'Liste', rows: [['Parça Kodu', 'Adet'], ['LM358', 5]] },
      { name: 'Ek', rows: [['Bileşen', 'Kaç tane'], ['NE555', 40]] },
    ]);
    expect(written(d)).toEqual(['LM358=5']);
    expect(d.table!.map).toMatchObject({ 'Bileşen': null, 'Kaç tane': null });
    expect(d.skipped).toEqual(['NE555 | 40']);
    const only = await xlsx([{ name: 'Ek', rows: [['Bileşen', 'Kaç tane'], ['NE555', 40]] }]);
    expect(only.rows).toEqual([]);
    expect(only.table!.columns).toEqual(['Bileşen', 'Kaç tane']);
  });
});

describe('what the owner changed on the review screen', () => {
  it('stays when a column is given another field', async () => {
    pendingDraft.value = await csv('Kod;Adet;Yer\nLM358;5;A1\nNE555;x;A2\nTL072;7;A3\nBC547;9;A4\n');
    await changeLines(['0.0'], { units: 6 });
    await changeLines(['0.1'], { units: 2, pack: 10 });
    await changeLines(['0.2'], { include: false });
    await changeLines(['0.3'], { part_code: 'BC548' });
    await remap({ ...open().table!.map, Yer: 'notes' });
    const d = open();
    expect(written(d)).toEqual(['LM358=6', 'NE555=20', 'BC548=9']);
    expect(d.rows.map((r) => r.notes)).toEqual(['A1', 'A2', 'A3', 'A4']);
    expect(d.rows[2]!.include).toBe(false);
    expect(d.rows[1]!.issues.map((i) => i.code)).not.toContain('no-quantity');
    expect(d.rows[1]!.why).toContainEqual({ code: 'count-edited' });
  });

  it('stays when a sheet is switched off and on again', async () => {
    pendingDraft.value = await xlsx([{ name: 'A', rows: [['Kod', 'Adet'], ['LM358', 5]] }, { name: 'B', rows: [['Kod', 'Adet'], ['NE555', 7]] }]);
    await changeLines(['1.0'], { units: 8 });
    await switchSheet(1, false);
    await switchSheet(1, true);
    expect(written(open())).toEqual(['LM358=5', 'NE555=8']);
  });

  it('looks a corrected code up again', async () => {
    const known = { part_code: 'IRFZ44N', category: 'Transistors', subcategory: 'N-Channel', package: 'TO-220', manufacturer: 'Infineon', mpn: '', description: 'N-MOSFET', datasheet_url: '', voltage_max: 55, current_max: 49 } as LibraryPart;
    vi.spyOn(api, 'lookupLibrary').mockImplementation(async (codes) => codes.map((c) => (c === 'IRFZ44N' ? known : null)));
    pendingDraft.value = await csv('Kod;Adet\nLM7805;5\n');
    expect(pendingDraft.value.rows[0]).toMatchObject({ category: 'ICs' });
    await changeLines(['0.0'], { part_code: 'IRFZ44N' });
    expect(pendingDraft.value.rows[0]).toMatchObject({ part_code: 'IRFZ44N', category: 'Transistors', package: 'TO-220', voltage_max: 55, units: 5 });
  });

  it('keeps the shop, whose pack rule counts the pieces', async () => {
    pendingDraft.value = { ...(await csv('Ürün;Adet;Kod\n91K 603 SMD Direnç - 10 Adet;3;\n')), site: 'motorobit' };
    await remap({ ...open().table!.map, Kod: 'notes' });
    expect(open().rows[0]).toMatchObject({ units: 3, pack: 10, preferred_supplier: 'Motorobit' });
    expect(open().site).toBe('motorobit');
  });
});

describe("the app's own exports", () => {
  const own = (col_key: string, col_label: string): CustomColumn => ({ id: 1, col_key, col_label, col_type: 'text', is_visible: true, order_index: 0 }) as CustomColumn;

  it('come back complete from CSV, with the own columns under their label', async () => {
    customColumns.value = [own('cc_raf', 'Raf'), own('cc_value', 'Value'), own('cc_proje', 'Proje kodu')];
    const d = await csv(`${EXPORT_HEAD.join(',')},Raf,Value,Proje kodu\r\nR-10K,Resistors,SMD,100,0805,Yageo,RC0805,Kutu 1,Özdisan,150,,10k,1%,0.125,Direnç,https://example.com/a.pdf,0.05,not,2026-10-03 10:00:00,B2,iki,P7\r\n`);
    const [row] = toImportRows(d.rows);
    expect(row).toMatchObject({
      part_code: 'R-10K', quantity: 100, location: 'Kutu 1', preferred_supplier: 'Özdisan', voltage_max: 150, resistance: '10k', tolerance: '1%', power_rating: 0.125, unit_price: 0.05,
      custom_fields: { cc_raf: 'B2', cc_value: 'iki', cc_proje: 'P7' },
    });
    expect(d.table!.unread).toEqual([]);
  });

  it('come back complete from JSON, with the parameters', async () => {
    customColumns.value = [own('cc_raf', 'Raf')];
    const d = await readFile('export.json', new TextEncoder().encode(JSON.stringify([
      { part_code: 'IRFZ44N', category: 'Transistors', quantity: 12, unit_price: 1.234, updated_at: '2026-10-03', attributes: { qg: 63, vgs_th: '4 V' }, custom_fields: { cc_raf: 'B2', cc_gone: 'x' } },
    ])));
    const [row] = toImportRows(d.rows);
    expect(row).toMatchObject({ quantity: 12, unit_price: 1.234, attributes: { qg: 63, vgs_th: '4 V' }, custom_fields: { cc_raf: 'B2' } });
    // A column that is no longer there is not read, and is named.
    expect(d.table!.unread).toEqual(['cc_gone']);
  });

  it('come back with the own columns of the old app, whose keys have no prefix', async () => {
    customColumns.value = [own('rohs', 'RoHS'), own('raf_no', 'Raf no')];
    const d = await csv('Part Code;Quantity;RoHS;Raf no\nLM358;5;evet;B2\n');
    expect(toImportRows(d.rows)[0]).toMatchObject({ custom_fields: { rohs: 'evet', raf_no: 'B2' } });
  });

  it('come back with an own column of the old app that has the key of a field', async () => {
    customColumns.value = [own('tolerance', 'Tolerance')];
    const expected = { tolerance: '1%', custom_fields: { tolerance: 'loose' } };
    const json = await readFile('export.json', new TextEncoder().encode(JSON.stringify([{ part_code: 'R1', quantity: 5, tolerance: '1%', custom_fields: { tolerance: 'loose' } }])));
    expect(toImportRows(json.rows)[0]).toMatchObject(expected);
    const text = await csv('Part Code,Quantity,Tolerance,Tolerance\nR1,5,1%,loose\n');
    expect(toImportRows(text.rows)[0]).toMatchObject(expected);
  });

  it('and other lists give the stored category for the name of any language', async () => {
    const d = await csv('Parça kodu;Adet;Kategori\nVida M3;5;Mekanik\nU1;2;Микросхемы\nR1;3;Widerstände\nX1;1;Kutular\n');
    expect(d.rows.map((r) => r.category)).toEqual(['Mechanical', 'ICs', 'Resistors', 'Kutular']);
  });
});

it('columns that are not read are named, and the other columns that could be the count', async () => {
  const d = await csv('Ürün Kodu;Stok Miktarı;Sipariş Adedi;KDV (%20);Boş\nLM358;250;5;1,2;\n');
  expect(d.table!.unread).toEqual(['KDV (%20)']);
  expect(d.table!.counts).toEqual(['Sipariş Adedi', 'Stok Miktarı']);
});
