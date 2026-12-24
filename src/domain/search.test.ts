import { describe, expect, it } from 'vitest';
import { fold, matchesAll, matcher, rankCandidates, editDistance, searchText } from './search';

describe('fold', () => {
  it('folds Turkish dotted and dotless i in any UI language', () => {
    expect(fold('DİRENÇ')).toBe('direnc');
    expect(fold('Direnç')).toBe('direnc');
    expect(fold('IŞIK')).toBe('isik');
    expect(fold('ışık')).toBe('isik');
    expect(fold('IRF540N')).toBe('irf540n');
    expect(fold('ÇİP-İıŞş')).toBe('cip-iiss');
  });
  it('drops accents', () => {
    expect(fold('Lötfett')).toBe('lotfett');
  });
});

describe('matching', () => {
  it('all words must match', () => {
    const h = fold('LM358 dual op-amp SO8 Özdisan şasi');
    expect(matchesAll(h, 'lm358 ozdisan sasi')).toBe(true);
    expect(matchesAll(h, 'lm358 tl431')).toBe(false);
  });
  it('ranks near misses', () => {
    expect(rankCandidates('BJT NP', ['BJT NPN', 'BJT PNP', 'MOSFET'])[0]).toBe('BJT NPN');
    expect(editDistance('abcd', 'abdc')).toBe(1);
  });
  it('knows what a mistyped word was meant to be, also when the rest of it is missing', () => {
    const codes = ['BC547B', 'BC557B', 'LM7805CT', 'LM358', 'IRFZ44N', 'Kondansatörler', 'Transistörler', 'Hızlı toparlanmalı', 'Dirençler'];
    for (const [typed, meant] of [['BC574', 'BC547B'], ['LM7085', 'LM7805CT'], ['irfz4n', 'IRFZ44N'], ['kondansotor', 'Kondansatörler'], ['tranzistor', 'Transistörler'],
      ['trasnistör', 'Transistörler'], ['direnk', 'Dirençler'], ['topralan', 'Hızlı toparlanmalı']]) {
      expect(rankCandidates(typed!, codes)[0], typed).toBe(meant);
    }
  });
  it('offers nothing for words that look like nothing', () => {
    expect(rankCandidates('xyz', ['BC547B', 'LM7805CT', 'Dirençler'])).toEqual([]);
    expect(rankCandidates('ab', ['BC547B', 'AD620', 'Dirençler'])).toEqual([]);
  });
});

describe('values in the search', () => {
  const finds = (text: string, query: string) => matcher(query)(searchText([text]));

  it.each([
    ['4.7uF 25V', '4,7uF'], ['4,7 µF', '4.7uf'], ['4K7', '4.7k'], ['4.7k', '4k7'], ['4.7 kΩ', '4K7'], ['2u2', '2.2uF'], ['RC0603FR-074K7L', '4.7k'],
    ['100nF X7R', '0.1uF'], ['0,1uF', '100nF'], ['4700pF', '4.7nF'], ['0.02A', '20mA'], ['8 MHz', '8mhz'], ['0.008MHz', '8 kHz'],
    ['1%', '%1'], ['±1%', '1%'], ['470Ω', '470R'], ['470 ohm', '470r'], ['10 kohm', '10K'], ['4700R', '4.7k'], ['0.25W', '0,25 W'], ['50V', '50 V'],
  ])('%s is found by %s', (text, query) => {
    expect(finds(text, query)).toBe(true);
  });

  it.each([
    ['210K', '10k'], ['0.1%', '1%'], ['11%', '1%'], ['4.7k', '7k'], ['47K', '4.7k'], ['4.07k', '7k'], ['250V', '50V'], ['14.7uF', '4.7uF'], ['470nF', '4.7nF'],
    ['1k5', '1k'], ['4K75', '4k7'], ['RC0603FR-07210KL', '10k'], ['CRCW0805210K0FKEA', '10k'], ['0.1uF', '10nF'], ['22mA', '2mA'], ['10nF', '10uF'],
  ])('%s is another value than %s', (text, query) => {
    expect(finds(text, query)).toBe(false);
  });

  it.each([
    ['RC0603FR-0710KL', '10k'], ['CRCW080510K0FKEA', '10k'], ['0603,10K,1%', '10k'], ['0603,10K,1%', '1%'], ['R120610K', '10k'], ['IRF540N', '540n'], ['L78M05', '78m05'],
    ['LL-1N4148', '1n4'], ['LL-1N4148', '1n41'], ['2N3904', '2n'], ['LM7805CT', '7805ct'], ['pins 1,2,3', '1,2,3'], ['SO-8', 'so-8'], ['1% 100k', '1% 100k'],
  ])('and the code or text %s is still found by %s', (text, query) => {
    expect(finds(text, query)).toBe(true);
  });

  it('keeps the words of two fields apart', () => {
    expect(matcher('10k')(searchText(['part 10', 'k']))).toBe(false);
    expect(matcher('lm358 so8')(searchText(['LM358', '', 'SO8']))).toBe(true);
  });
});
