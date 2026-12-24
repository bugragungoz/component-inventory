import { buildPayload, parseCinvPayload } from '@cinv/core';
import { describe, expect, it } from 'vitest';
import type { LibraryPart } from '../../api/types';
import { guessColumnMap } from '../../domain/importCore';
import { draftFromCinv, draftFromTable, editRows, enrich, needsLook, pieces, totals } from './draft';
import { decodeText, parseCsv, tableFromCsv } from './parsers';
import { toImportRows } from './plan';

const cinv = (site: string, items: Array<{ name: string; code?: string; qty: number; packSize?: number }>) => {
  const r = parseCinvPayload(buildPayload({ site, kind: 'order', url: '', items }));
  if (!r.ok) throw new Error(r.error);
  return draftFromCinv(r.payload, 'link', r.dropped);
};

describe('import draft', () => {
  it('applies the Motorobit pack rule and says why', () => {
    const d = cinv('motorobit', [{ name: '91K 603 SMD Direnç - 10 Adet', qty: 10 }, { name: 'IRFZ44N - 55V 49A Mosfet - TO220', qty: 8 }]);
    expect(d.rows.map(pieces)).toEqual([100, 8]);
    expect(d.rows[0]!.why).toContainEqual({ code: 'pack-rule', size: 10 });
    expect(d.rows[1]!.part_code).toBe('IRFZ44N');
    expect(d.rows[1]!.issues).toContainEqual({ code: 'code-from-name' });
  });

  it('gives two pack sizes of one Motorobit product the same code', () => {
    const d = cinv('motorobit', [{ name: '91K 603 SMD Direnç - 10 Adet', qty: 1 }, { name: '91K 603 SMD Direnç - 50 Adet', qty: 2 }]);
    expect(d.rows.map((r) => r.part_code)).toEqual(['91K 603 SMD Direnç', '91K 603 SMD Direnç']);
    expect(d.rows.map(pieces)).toEqual([10, 100]);
    const t = draftFromTable([{ Product: '91K 603 SMD Direnç - 20 Adet', Qty: '3' }], { Product: 'description', Qty: 'quantity' }, 'pdf', 'order.pdf', 'motorobit');
    expect(t.rows[0]).toMatchObject({ part_code: '91K 603 SMD Direnç', pack: 20, units: 3 });
  });

  it('never reads "8\'li" or "16\'lı" as a pack', () => {
    const d = cinv('robocombo', [{ name: "8'li DIP Switch", code: '1605200024', qty: 1 }, { name: "16'lı Entegre Soketi", code: '1603250319', qty: 5 }]);
    expect(d.rows.map((r) => r.pack)).toEqual([1, 1]);
    expect(d.rows.map(pieces)).toEqual([1, 5]);
    // A Robocombo code is the shop's stock code: kept in the notes, never the part code.
    expect(d.rows[0]!.part_code).not.toBe('1605200024');
    expect(d.rows[0]!.notes).toContain('1605200024');
  });

  it('keeps Özdisan codes, which are manufacturer part numbers', () => {
    const d = cinv('ozdisan', [{ name: 'IC-2101 HIGH-LOW DRIVER SOP8 IR', code: 'IR2101STRPBF', qty: 3 }]);
    expect(d.rows[0]).toMatchObject({ part_code: 'IR2101STRPBF', units: 3, pack: 1 });
    expect(needsLook(d.rows[0]!)).toBe(false);
  });

  it('flags a count it cannot read instead of guessing', () => {
    const raw = [{ Code: 'A1', Qty: '3' }, { Code: 'A2', Qty: 'çok' }, { Code: 'A3', Qty: '2,5' }];
    const d = draftFromTable(raw, guessColumnMap(raw), 'csv', 'x.csv');
    expect(d.rows.map((r) => r.units)).toEqual([3, null, 3]);
    expect(d.rows[1]!.issues[0]).toMatchObject({ code: 'no-quantity', raw: 'çok' });
    expect(d.rows[2]!.issues[0]).toMatchObject({ code: 'not-whole', raw: '2,5' });
    expect(totals(d.rows)).toMatchObject({ lines: 2, unreadable: 1 });
    expect(toImportRows(d.rows).map((r) => r.part_code)).toEqual(['A1', 'A3']);
  });

  it('keeps a count of 0 (a stock list line that is out), never an unreadable one', () => {
    const raw = [{ Code: 'Z10', Qty: '0' }, { Code: 'Z12', Qty: '5' }, { Code: 'Z15', Qty: '' }];
    const d = draftFromTable(raw, guessColumnMap(raw), 'csv', 'x.csv');
    expect(toImportRows(d.rows).map((r) => [r.part_code, r.quantity])).toEqual([['Z10', 0], ['Z12', 5]]);
  });

  it('reads shop numbers: 1.000 is a thousand', () => {
    const raw = [{ 'Parça Kodu': 'R1', Adet: '1.000' }];
    expect(draftFromTable(raw, guessColumnMap(raw), 'csv', 'x').rows[0]!.units).toBe(1000);
  });

  it('marks codes that appear on several lines (summed when written)', () => {
    const raw = [{ Code: 'LM7805', Qty: '2' }, { Code: 'lm7805', Qty: '3' }];
    const d = draftFromTable(raw, guessColumnMap(raw), 'csv', 'x');
    expect(d.rows[0]!.issues).toContainEqual({ code: 'duplicate', count: 2 });
  });

  it('fills empty fields from the library without overwriting', () => {
    const raw = [{ Code: 'LM7805', Qty: '2', Package: 'TO-220F' }];
    const d = draftFromTable(raw, guessColumnMap(raw), 'csv', 'x');
    const [r] = enrich(d.rows, [part('LM7805', { mpn: 'LM7805CT' })]);
    expect(r).toMatchObject({ category: 'ICs', package: 'TO-220F', manufacturer: 'ST', mpn: 'LM7805CT' });
    expect(r!.issues).toContainEqual({ code: 'filled-library', source: 'library' });
  });
});

const part = (part_code: string, extra: Partial<LibraryPart> = {}): LibraryPart => ({
  part_code, mpn: '', category: 'ICs', subcategory: 'Voltage Regulator', package: 'TO-220', manufacturer: 'ST', description: '5V regulator', datasheet_url: '',
  voltage_max: 35, current_max: 1.5, resistance: '', tolerance: '', power_rating: null, attributes: {}, ...extra,
});
const codes = (...list: string[]) => draftFromTable(list.map((Code) => ({ Code, Qty: '1' })), { Code: 'part_code', Qty: 'quantity' }, 'csv', 'x');

describe('what the library and the rules add', () => {
  it('is sent as a suggestion, so it never replaces what a part already says', () => {
    const raw = [{ Code: 'LM7805', Qty: '2', Package: 'TO-220F', Place: 'Box 1' }];
    const [row] = toImportRows(enrich(draftFromTable(raw, guessColumnMap(raw), 'csv', 'x').rows, [part('LM7805')]));
    expect(row).toMatchObject({ category: 'ICs', package: 'TO-220F', location: 'Box 1' });
    expect(row!.suggested!.slice().sort()).toEqual(['category', 'current_max', 'description', 'manufacturer', 'subcategory', 'voltage_max']);
    const [guess] = toImportRows(enrich(draftFromTable([{ Name: 'Kırmızı LED 5mm', Qty: '4' }], { Name: 'description', Qty: 'quantity' }, 'csv', 'x').rows, [null]));
    expect(guess).toMatchObject({ category: 'LEDs' });
    expect(guess!.suggested).toEqual(['category', 'subcategory']);
  });

  it('is not what the shop is called, or its own number, on a part that has a supplier and notes', () => {
    const [row] = toImportRows(cinv('robocombo', [{ name: "8'li DIP Switch", code: '1605200024', qty: 1 }]).rows);
    expect(row!.suggested).toEqual(['preferred_supplier', 'notes']);
  });

  it('is nothing from another part whose number only starts the same', () => {
    const rows = enrich(codes('74LS107', 'LM3524N', 'CD40174').rows, [part('74LS10', { subcategory: 'NAND' }), null, null]);
    for (const r of rows) expect(r).toMatchObject({ package: '', manufacturer: '', description: '', datasheet_url: '' });
    // The rules may still know the family of the number itself (74LS is logic), but not which gate it is.
    expect(rows[0]!.subcategory).not.toBe('NAND');
    expect(rows[1]!.category).not.toBe('Sensors');
  });

  it('is only the kind of part for a variant of the number', () => {
    const [diode, regulator] = enrich(codes('1N4148W', 'LM317LZ').rows, [null, part('LM317', { subcategory: 'Linear Regulator' })]);
    expect(diode).toMatchObject({ category: 'Diodes', package: '', datasheet_url: '', voltage_max: null });
    expect(regulator).toMatchObject({ category: 'ICs', subcategory: 'Linear Regulator', package: '', manufacturer: '', voltage_max: null, mpn: '' });
  });

  it('is not the chip for a board that carries its name', () => {
    const d = cinv('robocombo', [{ name: 'L298N Motor Sürücü Modülü', qty: 1 }, { name: 'TP4056 Şarj Modülü', qty: 2 }]);
    for (const r of enrich(d.rows, [part('L298N', { category: 'ICs' }), null])) expect(r).toMatchObject({ category: 'Modules', package: '', datasheet_url: '' });
  });

  it('is the category in the link of an Özdisan product', () => {
    const d = cinv('ozdisan', [{ name: 'XQ-7731 SOIC-16', code: 'XQ7731', qty: 3 }]);
    const link = 'https://www.ozdisan.com/p/Shift-Registers-252/xq7731-519664';
    const [r] = enrich([{ ...d.rows[0]!, url: link }], [null]);
    expect(r).toMatchObject({ category: 'ICs', subcategory: 'Shift Register' });
    expect(r!.suggested).toEqual(expect.arrayContaining(['category', 'subcategory']));
  });

  it('goes with the code when the owner corrects it', () => {
    const d = codes('LM7805', 'BC547');
    const filled = { ...d, rows: enrich(d.rows, [part('LM7805'), null]) };
    const [r] = editRows(filled, new Set(['0.0']), { part_code: 'NE556' }).rows;
    expect(r).toMatchObject({ part_code: 'NE556', category: '', package: '', manufacturer: '', voltage_max: null, suggested: [] });
    expect(r!.issues).toEqual([]);
  });
});

describe('CSV', () => {
  it('handles quotes, semicolons and the Turkish Windows code page', () => {
    expect(parseCsv('a;b\n"x;1";"say ""hi"""\n')).toEqual([['a', 'b'], ['x;1', 'say "hi"']]);
    const cp1254 = Uint8Array.from([0x50, 0x61, 0x72, 0xe7, 0x61, 0x3b, 0x41, 0x64, 0x65, 0x74, 0x0a, 0x44, 0xfe, 0x3b, 0x32, 0x0a]);
    expect(decodeText(cp1254)).toBe('Parça;Adet\nDş;2\n');
    expect(tableFromCsv(new TextEncoder().encode('﻿Part Code,Quantity\nNE555,4\n')).rows).toEqual([{ 'Part Code': 'NE555', Quantity: '4' }]);
  });
});

describe('a printed order', () => {
  const printed = (rows: Array<Record<string, string>>) => draftFromTable(rows, guessColumnMap(rows), 'pdf', 'order.pdf').rows;

  it('is read when an e-invoice calls the parts "Mal Hizmet"', () => {
    const [r] = printed([{ 'Sıra No': '1', 'Mal Hizmet': 'IRFZ44N Mosfet TO-220', Miktar: '10 Adet', 'Mal Hizmet Tutarı': '0,50 TL' }]);
    expect(r).toMatchObject({ part_code: 'IRFZ44N', name: 'IRFZ44N Mosfet TO-220', units: 10 });
  });

  it('never has one piece on a line whose count was not found in the count column', () => {
    const rows = printed([{ 'Ürün Kodu': 'LM358', Adet: '5' }, { 'Ürün Kodu': 'NE555' }]);
    expect(rows.map((r) => r.units)).toEqual([5, null]);
    expect(rows[1]!.issues).toContainEqual({ code: 'empty-count' });
  });

  it('gives the code alone when code and name ran into one column', () => {
    const [r] = printed([{ 'Ürün Kodu': 'IRFZ44N Mosfet TO-220', Adet: '5' }]);
    expect(r).toMatchObject({ part_code: 'IRFZ44N', name: 'IRFZ44N Mosfet TO-220' });
    expect(needsLook(r!)).toBe(true);
  });
});

it('a line that the list has as cancelled or sent back is to be checked', () => {
  const says = ['Teslim edildi', 'İptal edildi', 'İADE', 'Storniert', 'Cancelled', 'Отменён', '已取消', 'İade süresi doldu', 'Cancel button', ''];
  const rows = says.map((Durum, i) => ({ 'Ürün Kodu': `A-${i}`, Adet: '5', Durum }));
  const d = draftFromTable(rows, guessColumnMap(rows), 'csv', 'x');
  expect(d.rows.filter(needsLook).map((r) => r.part_code)).toEqual(['A-1', 'A-2', 'A-3', 'A-4', 'A-5', 'A-6']);
  expect(d.rows[1]!.issues).toEqual([{ code: 'given-back', status: 'İptal edildi' }]);
  expect(d.rows.every((r) => r.include && r.units === 5)).toBe(true);
});
