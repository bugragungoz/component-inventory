import { describe, expect, it } from 'vitest';
import type { RawRow } from './importCore';
import { applyColumnMap, chooseField, cropPdfTableRows, detectDelimiter, guessColumnMap, IMPORT_FIELDS, isSummaryRow, normalizeHeader, tableToRows } from './importCore';
import { extractMpnFromText, isPlaceholderPartCode, resolvePartCode } from './importFixup';
import { lookupComponent } from './classify/datasheetDb';
import { inEveryLanguage } from '../i18n';

describe('header mapping', () => {
  it('maps Turkish and English names', () => {
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(normalizeHeader('Parca Kodu')).toBe('part_code');
    expect(normalizeHeader('Ürün Kodu:')).toBe('part_code');
    expect(normalizeHeader('Adet')).toBe('quantity');
    expect(normalizeHeader('Tedarikçi')).toBe('preferred_supplier');
    expect(normalizeHeader('Brand')).toBe('manufacturer');
    expect(normalizeHeader('Seri No')).toBeNull();
    expect(normalizeHeader('URL')).toBeNull();
    expect(normalizeHeader('Datasheet')).toBe('datasheet_url');
  });
  it.each([
    ['MİKTAR', 'quantity'], ['SİPARİŞ ADEDİ', 'quantity'], ['KATEGORİ', 'category'], ['ÜRETİCİ', 'manufacturer'], ['TEDARİKÇİ', 'preferred_supplier'],
    ['BİRİM FİYAT', 'unit_price'], ['SİPARİŞ KODU', 'part_code'], ['GERİLİM', 'voltage_max'], ['AÇIKLAMA', 'description'], ['PARÇA KODU', 'part_code'],
  ])('knows the upper-case Turkish header %s', (header, field) => {
    expect(normalizeHeader(header)).toBe(field);
  });
  it.each([
    ['Kod', 'part_code'], ['Ürün', 'description'], ['Parça Adı', 'description'], ['Stok Adedi', 'quantity'], ['Miktar (adet)', 'quantity'], ['Miktar [Adet]', 'quantity'],
    ['Order Qty.', 'quantity'], ['Quantity Ordered', 'quantity'], ['Mfr. Part #', 'mpn'], ['Mfr. No', 'mpn'], ['Unit Price($)', 'unit_price'], ['Birim Fiyat (TL)', 'unit_price'],
    ['Artikelnummer', 'part_code'], ['Menge', 'quantity'], ['Anzahl', 'quantity'], ['Stückzahl', 'quantity'], ['Bezeichnung', 'description'], ['Hersteller-Nr.', 'mpn'], ['Lagerplatz', 'location'],
    ['Bestellnummer des Kunden', null], ['Toplam Tutar (Adet x Fiyat)', null], ['Sipariş No', null], ['Fatura Tarihi', null],
  ])('reads the usual header %s as %s', (header, field) => {
    expect(normalizeHeader(header)).toBe(field);
  });
  it('knows every field name the screens show, in all languages', () => {
    const unknown = IMPORT_FIELDS.flatMap((f) => inEveryLanguage(`field.${f}`).filter((label) => normalizeHeader(label) !== f).map((label) => `${f}: ${label}`));
    expect(unknown).toEqual([]);
  });
  it("knows the headers of the app's own exports", () => {
    const own = ['Part Code', 'Category', 'Subcategory', 'Quantity', 'Package', 'Manufacturer', 'MPN', 'Storage Place', 'Supplier', 'V Max', 'I Max', 'Value', 'Tolerance', 'Power (W)', 'Description',
      'Datasheet', 'Unit Price', 'Notes'];
    expect(own.map(normalizeHeader)).toEqual(['part_code', 'category', 'subcategory', 'quantity', 'package', 'manufacturer', 'mpn', 'location', 'preferred_supplier', 'voltage_max', 'current_max',
      'resistance', 'tolerance', 'power_rating', 'description', 'datasheet_url', 'unit_price', 'notes']);
    // The JSON export has the field names themselves.
    expect(IMPORT_FIELDS.filter((f) => normalizeHeader(f) !== f)).toEqual([]);
  });
  it('merges sheets with different header names', () => {
    const raw: RawRow[] = [{ 'Parca Kodu': 'LM7805', Adet: '3' }, { 'Part Code': 'NE555P', Qty: '2' }];
    const rows = applyColumnMap(raw, guessColumnMap(raw));
    expect(rows.map((r) => [r.values.part_code, r.values.quantity])).toEqual([['LM7805', '3'], ['NE555P', '2']]);
    expect(rows.map((r) => r.from.quantity)).toEqual(['Adet', 'Qty']);
  });
  it('lets one column of a sheet feed the count, the best one', () => {
    const count = (...headers: string[]) => {
      const map = guessColumnMap([Object.fromEntries(headers.map((h) => [h, '1']))]);
      return headers.filter((h) => map[h] === 'quantity');
    };
    expect(count('Stok Miktarı', 'Sipariş Adedi')).toEqual(['Sipariş Adedi']);
    expect(count('Amount', 'Qty')).toEqual(['Qty']);
    expect(count('Toplam Adet', 'Adet')).toEqual(['Adet']);
    expect(count('Kalan Adet', 'Talep Miktarı')).toEqual(['Talep Miktarı']);
    expect(count('Bestand', 'Anzahl')).toEqual(['Anzahl']);
    expect(count('Stock')).toEqual(['Stock']);
  });
  it('gives the count to another column when the owner says so', () => {
    const rows: RawRow[] = [{ Kod: 'LM358', Adet: '5', Koli: '2' }, { Code: 'NE555', Qty: '3' }];
    const map = chooseField(rows, guessColumnMap(rows), 'Koli', 'quantity');
    expect(map).toMatchObject({ Koli: 'quantity', Adet: null, Qty: 'quantity' });
    expect(chooseField(rows, map, 'Koli', null)).toMatchObject({ Koli: null, Adet: null, Qty: 'quantity' });
  });
  it('a second column for the same field does not overwrite the first', () => {
    const raw: RawRow[] = [{ Code: 'A1', 'Stok Kodu': 'X', Qty: '1' }, { Code: '', 'Stok Kodu': 'B2', Qty: '1' }];
    const rows = applyColumnMap(raw, guessColumnMap(raw));
    expect(rows.map((r) => r.values.part_code)).toEqual(['A1', 'B2']);
  });
  it('finds the header row below a title block', () => {
    const { rows, recognized } = tableToRows([['Özdisan Elektronik'], ['Sipariş', '1234'], ['Ürün Kodu', 'Açıklama', 'Adet'], ['LM358ADT', 'IC-358', '10']]);
    expect(recognized).toBe(3);
    expect(rows[0]).toEqual({ 'Ürün Kodu': 'LM358ADT', Açıklama: 'IC-358', Adet: '10' });
  });
});

describe('PDF table cropping', () => {
  it('stops at the first totals row and drops repeated page headers', () => {
    const rows: RawRow[] = [
      { 'Urun Kodu': 'LM7805', Adet: '3' },
      { 'Urun Kodu': 'Urun Kodu', Adet: 'Adet' },
      { 'Urun Kodu': 'NE555P', Adet: '2' },
      { 'Urun Kodu': 'Ara Toplam', Adet: '' },
      { 'Urun Kodu': 'Benzer Urunler', Adet: '5' },
    ];
    expect(cropPdfTableRows(rows).map((r) => r['Urun Kodu'])).toEqual(['LM7805', 'NE555P']);
  });
  it('knows total labels but not part names', () => {
    expect(isSummaryRow(['KDV Toplam:', '10'])).toBe(true);
    expect(isSummaryRow(['Genel Toplam', '99'])).toBe(true);
    expect(isSummaryRow(['Grand Total'])).toBe(true);
    expect(isSummaryRow(['İNDİRİM', '-5,00'])).toBe(true);
    expect(isSummaryRow(['KDV DAHİL'])).toBe(true);
    expect(isSummaryRow(['KARGO ÜCRETİ'])).toBe(true);
    expect(isSummaryRow(['TOTAL-1234 kondansator'])).toBe(false);
    expect(isSummaryRow(['LM7805'])).toBe(false);
  });
});

describe('part numbers from names', () => {
  it.each([
    ['IRFZ44N - 55V 49A Mosfet - TO220', 'IRFZ44N'],
    ['MCP6002T-I/SN SOIC-8 Smd OpAmp Entegresi', 'MCP6002T-I/SN'],
    ['BAT54S SMD Schottky Diyot', 'BAT54S'],
    ['2N2222 NPN Tip Transistör', '2N2222'],
    ['Ad620 Yüksek Hassasiyetli Mikrovolt', 'AD620'],
    ['Royal Ohm CQ02WGF4700TCE 47R 1%', 'CQ02WGF4700TCE'],
    ['91K 603 SMD Direnç - 10 Adet', null],
    ['Panel Tipi 0-100V Voltmetre', null],
    ['4x100mm Düz Uçlu Elektronikçi Tornavida', null],
    ['40 pin Erkek B Tipi Header 23mm (180 Derece)', null],
    ['5mR 2512 3W SMD Şönt Direnç', null],
  ])('%s -> %s', (name, code) => {
    expect(extractMpnFromText(name)).toBe(code);
  });
  it('the code column first, then the maker number, then a part number in the name', () => {
    expect(isPlaceholderPartCode('IMP-0003')).toBe(true);
    expect(resolvePartCode({ part_code: '10K', mpn: 'RC0805FR-0710KL' })).toEqual({ code: '10K', from: 'part_code' });
    expect(resolvePartCode({ part_code: '', mpn: 'WR04X1003FTL', description: '' })).toEqual({ code: 'WR04X1003FTL', from: 'mpn' });
    expect(resolvePartCode({ mpn: 'DIP8', description: 'LM358 Opamp' })).toEqual({ code: 'LM358', from: 'description' });
    expect(resolvePartCode({ part_code: 'N/A', mpn: '-', description: 'Tornavida' })).toBeNull();
  });
});

describe('built-in part rules (ported unchanged)', () => {
  it('classifies Özdisan codes', () => {
    expect(lookupComponent('CQ02WGF4700TCE')?.category).toBe('Resistors');
    expect(lookupComponent('CRT03F7E4701')?.category).toBe('Resistors');
    expect(lookupComponent('MCF03KTB500103')?.category).toBe('Capacitors');
    expect(lookupComponent('WH148-1A-2-2K')?.category).toBe('Potentiometers');
  });
  it('keeps the 74-series and optocoupler fixes', () => {
    expect(lookupComponent('74HC595')?.subcategory).toBe('Logic');
    expect(lookupComponent('SN74HC595DR')?.category).toBe('ICs');
    expect(lookupComponent('STPS2L40')?.category).toBe('Diodes');
    expect(lookupComponent('4N35')?.subcategory).toBe('Optocoupler');
  });
});
