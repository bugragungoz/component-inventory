import { describe, expect, it } from 'vitest';
import {
  categorizeSuggestions, enrichSuggestions, heuristicClassify, isWeakDatasheetUrl, libraryMatch, mergeSuggestions,
  normaliseSimple, normalizeSuggestions, type BulkPart, type LibraryHint,
} from './bulk';

let id = 0;
const part = (p: Partial<BulkPart>): BulkPart => ({
  id: ++id, part_code: '', category: '', subcategory: '', description: '', manufacturer: '', package: '', notes: '', datasheet_url: '', quantity: 1, ...p,
});

describe('bulk auto-categorize', () => {
  it('identifies weak datasheet links and normalizes codes', () => {
    expect(isWeakDatasheetUrl('https://google.com/search?q=lm7805')).toBe(true);
    expect(isWeakDatasheetUrl('https://example.com/lm7805.pdf')).toBe(false);
    expect(normaliseSimple(' lm-7805. ')).toBe('LM7805');
  });

  it('categorizes uncategorized parts and never reads the current category', () => {
    const s = categorizeSuggestions([part({ part_code: 'PC817', category: 'Uncategorized' })]);
    expect(s[0]).toMatchObject({ kind: 'categorize', category: 'ICs', subcategory: 'Optocoupler', misfiled: false });
    const h = heuristicClassify(part({ part_code: 'ZZ1', description: '100nF ceramic', category: 'Resistors', notes: 'was in resistors' }));
    expect(h).toMatchObject({ category: 'Capacitors', partCodeBased: false });
  });

  it('does not flag a filed part on description keywords alone', () => {
    const s = categorizeSuggestions([part({ part_code: 'MYPART-1', category: 'Modules', description: 'npn transistor module' })]);
    expect(s).toEqual([]);
  });

  it('normalizes category spellings', () => {
    const s = normalizeSuggestions([part({ category: 'Diode' }), part({ category: 'Diodes' }), part({ category: 'My Bin' })]);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ kind: 'normalize', category: 'Diodes' });
  });

  it('fills empty fields from an exact library match', () => {
    const s = enrichSuggestions([part({ part_code: 'LM7805', category: '' })]);
    expect(s[0]?.kind).toBe('enrich');
  });

  it('fills nothing from a part whose code only starts alike', () => {
    for (const code of ['LM350T', 'LM3524N', '74LS107', '74LS145', 'CD40174', 'TL4310', 'ATTINY1306', 'LM317LZ', 'TPS54331DR', 'SS340']) {
      expect(enrichSuggestions([part({ part_code: code })]), code).toEqual([]);
    }
  });

  it('knows a type with an ending for package or reel, but not the package of it', () => {
    const [s] = enrichSuggestions([part({ part_code: 'LM358DR' })]);
    expect(s).toMatchObject({ kind: 'enrich', confidence: 'medium', patch: { category: 'ICs', subcategory: 'Op-Amp' } });
    expect(s?.kind === 'enrich' && s.patch.package).toBeUndefined();
    expect(enrichSuggestions([part({ part_code: '1N4148W' })])[0]).not.toHaveProperty('patch.package');
    expect(enrichSuggestions([part({ part_code: 'LM358N' })])[0]).toHaveProperty('patch.package', 'DIP-8');
  });

  it('does not write the data of a chip on the board that carries it', () => {
    expect(enrichSuggestions([part({ part_code: 'L298N', description: 'L298N Motor Sürücü Kartı' })])).toEqual([]);
  });

  it('asks the library, and does not believe an answer for another part', () => {
    const answer = (p: Partial<LibraryHint>): LibraryHint => ({ part_code: '', category: 'Sensors', subcategory: 'Temperature', description: 'From the library', package: 'SOT-23', manufacturer: 'Maker', ...p });
    expect(libraryMatch('zz-9000', answer({ part_code: 'ZZ9000' }))).toBe('exact');
    expect(libraryMatch('ZZ9000', answer({ part_code: 'ZZ9000DR' }))).toBe('variant');
    expect(libraryMatch('LM35', answer({ part_code: 'LM350' }))).toBeNull();
    const parts = [part({ part_code: 'ZZ9000' }), part({ part_code: 'ZZ9000' }), part({ part_code: 'ZZ9000' })];
    const library = [answer({ part_code: 'ZZ9000' }), answer({ part_code: 'ZZ9000DR' }), answer({ part_code: 'ZZ90001' })];
    const filled = enrichSuggestions(parts, library);
    expect(filled).toHaveLength(2);
    expect(filled[0]).toMatchObject({ confidence: 'high', patch: { package: 'SOT-23', manufacturer: 'Maker', description: 'From the library' } });
    expect(filled[1]).toMatchObject({ confidence: 'medium', patch: { description: 'From the library' } });
    expect(filled[1]).not.toHaveProperty('patch.package');
    expect(categorizeSuggestions(parts, library).map((s) => s.kind === 'categorize' && s.source)).toEqual(['library', 'library']);
  });

  it('leaves parts that are filed right where they are', () => {
    const filed: Array<[string, string]> = [['ATMEGA328P-PU', 'Microcontrollers'], ['PIC16F877A-I/P', 'Microcontrollers'], ['STM32F103C8T6', 'ICs'], ['WS2812B', 'LEDs'], ['TPS5430DDAR', 'ICs'],
      ['LM350T', 'ICs'], ['LM3524N', 'ICs'], ['DB37', 'Connectors'], ['DG408DJ', 'ICs'], ['TS922IDT', 'ICs'], ['0805 SMD LED Beyaz', 'LEDs'], ['0805 100nF 50V', 'Capacitors'],
      ['ESP32-WROOM-32', 'Modules'], ['L298N', 'Modules'], ['A4988', 'Modules'], ['NRF24L01', 'Modules'], ['CP2102', 'Modules']];
    const moved = categorizeSuggestions(filed.map(([part_code, category]) => part({ part_code, category }))).filter((s) => s.kind === 'categorize' && s.misfiled);
    expect(moved).toEqual([]);
    expect(categorizeSuggestions([part({ part_code: 'BC547', category: 'Resistors' })])[0]).toMatchObject({ category: 'Transistors', misfiled: true });
  });

  it('offers only the same code as a duplicate', () => {
    const [s, ...more] = mergeSuggestions([part({ part_code: 'LM-7805', quantity: 2, category: 'ICs' }), part({ part_code: 'lm7805', quantity: 3 }), part({ part_code: 'LM7805CT' }), part({ part_code: 'NE555' })]);
    expect(more).toEqual([]);
    expect(s).toMatchObject({ kind: 'merge', canonical: 'lm7805', total: 5 });
  });

  it('never offers two different parts as one', () => {
    const pairs = ['BC547A|BC547B', 'LM317T|LM317LZ', 'AMS1117-3.3|AMS1117-5.0', 'LM2596-5.0|LM2596-ADJ', 'ACS712-05B|ACS712-30A', 'TLP521-1|TLP521-4', 'ESP32-WROOM-32|ESP32-CAM', 'ATMEGA328P-PU|ATMEGA328P-AU',
      'NE555P|NE555D', '1N4148|1N4148W', 'MCR100-6|MCR100-8', '74LS10|74LS107', '74LS14|74LS145', 'CD4017|CD40174', 'LM35|LM350T', 'LM386N-1|LM386N-4', 'DS18B20|DS18B20 Prob', 'L298N|L298N Modül',
      'CFR-25JB-52-10K|CFR-25JB-52-1K', 'MF25 10K|MF25 47K', 'KF301-2P|KF301-3P', 'KF301 2P|KF3012P', '100nF|100pF', '4.7K|47K', '1m|1M', '10mH|10uH', 'BC337-40|BC337-25'];
    for (const pair of pairs) expect(mergeSuggestions(pair.split('|').map((part_code) => part({ part_code }))), pair).toEqual([]);
  });

  it('takes the same manufacturer number for the same part, unless a detail speaks against it', () => {
    const a = part({ part_code: 'Regulator', mpn: 'L7805CV', quantity: 4 });
    expect(mergeSuggestions([a, part({ part_code: '7805', mpn: 'l7805-cv' })])).toMatchObject([{ kind: 'merge', confidence: 'medium', canonical: 'Regulator' }]);
    expect(mergeSuggestions([part({ part_code: '10K', package: '0603' }), part({ part_code: '10k', package: '0805' })])).toEqual([]);
    expect(mergeSuggestions([part({ part_code: '10K', category: 'Resistors' }), part({ part_code: '10k', category: 'Potentiometers' })])).toEqual([]);
    expect(mergeSuggestions([part({ part_code: 'X', mpn: 'N/A' }), part({ part_code: 'Y', mpn: 'N/A' })])).toEqual([]);
  });
});
