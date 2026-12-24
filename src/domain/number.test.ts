import { describe, expect, it } from 'vitest';
import { hasTwoReadings, magnitude, parseLocaleNumber, parseQuantity, parseUserNumber, parseUserQuantity, parseWholeQuantity, storedNumber, userNumberText } from './number';

describe('parseQuantity (shop data, any locale)', () => {
  it.each([
    ['5', 5], ['100', 100], ['1.000', 1000], ['1,000', 1000], ['2.500', 2500],
    ['1.250,50', 1250.5], ['1,250.50', 1250.5], ['12.000', 12000], ['1.000.000', 1000000],
    ['0.500', 0.5], ['2,5', 2.5], ['3 Adet', 3], ['x3', 3], ['10 pcs', 10], ['10 Stk', 10], ['1.000 Stk.', 1000], ['5 Stück', 5], ['3 шт.', 3], [' 7 ', 7],
  ])('%s -> %s', (input, expected) => {
    expect(parseQuantity(input)).toBe(expected);
  });
  it.each([[''], [null], [undefined], ['-'], ['abc'], ['1.2.3'], ['-5']])('%s -> null', (input) => {
    expect(parseQuantity(input)).toBeNull();
  });
  it('takes a space between digits only as a thousands mark, never glues two numbers', () => {
    expect(parseQuantity('1 000')).toBe(1000);
    expect(parseQuantity('12\u00a0500')).toBe(12500);
    expect(parseQuantity('5 10,00')).toBeNull(); // a count and the price next to it
    expect(parseQuantity('12 3,00')).toBeNull();
  });
  it('whole counts only when a count must be whole', () => {
    expect(parseWholeQuantity('2,5')).toBeNull();
    expect(parseWholeQuantity('1.000')).toBe(1000);
  });
});

describe('parseLocaleNumber', () => {
  it.each([['3,90', 3.9], ['1.234,56', 1234.56], ['1,234.56', 1234.56], ['1.000.000', 1000000], ['4.7', 4.7]])('%s -> %s', (input, expected) => {
    expect(parseLocaleNumber(input)).toBe(expected);
  });
  it.each([
    ['0,0725', 0.0725], ['0,00005', 0.00005], ['12,3456', 12.3456], ['0.0725', 0.0725], ['1 234,56', 1234.56], ['1,234,567', 1234567],
  ])('a single mark is the decimal mark, however many digits follow: %s -> %s', (input, expected) => {
    expect(parseLocaleNumber(input)).toBe(expected);
  });
  it.each([['1,23,4567'], ['1.23.4'], ['12.34,56,7'], ['5 10,00'], ['1.23,456.7']])('%s has marks in places no number has them: null', (input) => {
    expect(parseLocaleNumber(input)).toBeNull();
  });
  it('rejects text', () => expect(parseLocaleNumber('12V')).toBeNull());
});

describe('parseUserQuantity (what the owner types, by UI locale)', () => {
  it('Turkish: dot groups thousands', () => {
    expect(parseUserQuantity('1.000', 'tr')).toBe(1000);
    expect(parseUserQuantity('25', 'tr')).toBe(25);
    expect(parseUserQuantity('2,5', 'tr')).toBeNull();
  });
  it('English: comma groups thousands, a dot is a decimal', () => {
    expect(parseUserQuantity('1,000', 'en')).toBe(1000);
    expect(parseUserQuantity('1.5', 'en')).toBeNull();
  });
  it('never turns a thousand written with the other mark into 1: a count has no decimal mark', () => {
    expect(parseUserQuantity('1,000', 'tr')).toBeNull();
    expect(parseUserQuantity('10,000', 'tr')).toBeNull();
    expect(parseUserQuantity('1.000', 'en')).toBeNull();
    expect(parseUserQuantity('1.250', 'zh-CN')).toBeNull();
    expect(parseUserQuantity('1.000', 'ru')).toBeNull();
    expect(parseUserQuantity('5,0', 'tr')).toBeNull();
  });
  it('reads grouped counts and spaces', () => {
    expect(parseUserQuantity('1.250.000', 'tr')).toBe(1250000);
    expect(parseUserQuantity('12 500', 'ru')).toBe(12500);
    expect(parseUserQuantity(' 0 ', 'tr')).toBe(0);
    expect(parseUserQuantity('', 'tr')).toBeNull();
  });
  it('rejects junk', () => {
    expect(parseUserQuantity('12a', 'en')).toBeNull();
    expect(parseUserQuantity('-3', 'tr')).toBeNull();
  });
});

describe('parseUserNumber (a value typed in a form, by UI locale)', () => {
  it('Turkish: a comma is the decimal mark, a dot groups thousands', () => {
    expect(parseUserNumber('0,0625', 'tr')).toBe(0.0625);
    expect(parseUserNumber('3,3', 'tr')).toBe(3.3);
    expect(parseUserNumber('1.000', 'tr')).toBe(1000);
    expect(parseUserNumber('1.234,5678', 'tr')).toBe(1234.5678);
  });
  it('Turkish: a dot that cannot group thousands is a decimal mark (numeric keypads type it)', () => {
    expect(parseUserNumber('3.3', 'tr')).toBe(3.3);
    expect(parseUserNumber('0.125', 'tr')).toBe(0.125);
    expect(parseUserNumber('0.0625', 'tr')).toBe(0.0625);
  });
  it('English: the other way round', () => {
    expect(parseUserNumber('0.0625', 'en')).toBe(0.0625);
    expect(parseUserNumber('1,000', 'en')).toBe(1000);
    expect(parseUserNumber('0,0625', 'en')).toBe(0.0625);
    expect(parseUserNumber('1,234.5', 'en')).toBe(1234.5);
  });
  it('rejects what is not one number', () => {
    for (const s of ['', '12V', '1.2.3', '1,2,3', '3 5', '--1', '.', ',']) expect(parseUserNumber(s, 'tr')).toBeNull();
  });
  it('knows when a mark could be read the other way', () => {
    for (const s of ['1.250', '1,250', ' 12.000 ', '-1,250']) expect(hasTwoReadings(s), s).toBe(true);
    for (const s of ['1250', '3,3', '0,125', '1.250,5', '1.250.000', '1234,567', '12V', '']) expect(hasTwoReadings(s), s).toBe(false);
  });
  it('reads back exactly what the form shows, in every language, for every size of value', () => {
    for (const loc of ['tr', 'en', 'de', 'ru', 'zh-CN', 'ar']) {
      for (const n of [0, 0.0625, 0.0014, 0.0125, 0.00000002, 0.1234, 1000, 1234.5678, 999999, 4.7, 1e-9]) {
        expect(parseUserNumber(userNumberText(n, loc), loc), `${loc} ${n} shown as ${userNumberText(n, loc)}`).toBe(n);
      }
    }
  });
});

describe('storedNumber (a number that lies in the database as text)', () => {
  it.each([['17.5', 17.5], ['2,5', 2.5], ['4', 4], [0.25, 0.25], ['0.000000001', 1e-9], ['-0.7', -0.7], [' 45 ', 45]])('%s -> %s', (input, expected) => {
    expect(storedNumber(input)).toBe(expected);
  });
  it.each([['abc'], [''], [null], [undefined], ['3 V'], ['±15'], [true], [NaN]])('%s is no number', (input) => {
    expect(storedNumber(input)).toBeNull();
  });
});

describe('magnitude (the size of a value as it is written on a part)', () => {
  it.each([
    ['220', 220], ['4.7k', 4700], ['4k7', 4700], ['4K7', 4700], ['150k', 150_000], ['1M', 1e6], ['1M5', 1.5e6], ['5m', 0.005], ['0R22', 0.22], ['10R', 10], ['4R7', 4.7],
    ['10 kΩ', 10_000], ['470 ohm', 470], ['1 MΩ', 1e6], ['5mΩ', 0.005], ['4,7 µF', 4.7e-6], ['100nF', 1e-7], ['22pf', 2.2e-11], ['10uH', 1e-5], ['1%', 1], ['±5%', 5], ['0,1 %', 0.1], ['0.25', 0.25],
  ])('%s -> %s', (input, expected) => {
    expect(magnitude(input)).toBeCloseTo(expected, 15);
  });
  it.each([[''], [null], ['abc'], ['10k-100k'], ['3.3V/5V'], ['J'], ['10 adet']])('%s has none', (input) => {
    expect(magnitude(input)).toBeNull();
  });
});
