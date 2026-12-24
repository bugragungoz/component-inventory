import { describe, expect, it } from 'vitest';
import { TAXONOMY } from '../taxonomy';
import { categorizeByDescription, lookupCanonical, lookupComponent, RULE_RESULTS } from './datasheetDb';
import { isVariantOf } from './suffix';
import { WORD_RESULTS } from './words';

describe('the built-in rules', () => {
  it('write only names of the taxonomy', () => {
    const names = new Set(TAXONOMY.flatMap((c) => ['', ...c.subcategories.map((s) => s.name)].map((s) => `${c.name} / ${s}`)));
    const written = [...RULE_RESULTS, ...WORD_RESULTS].map((r) => `${r.category} / ${r.subcategory}`);
    expect([...new Set(written)].filter((w) => !names.has(w))).toEqual([]);
  });

  it('take an ending for package, grade or reel, and no other', () => {
    const same = ['LM358|LM358N', 'LM358|LM358DR', 'LM358|LM358ADR', 'NE555|NE555P', 'TL072|TL072CP', 'IRF3205|IRF3205PBF', '1N4148|1N4148WS', 'BC547|BC547B', 'BD139|BD13916', 'ATMEGA328P|ATMEGA328PPU', 'ATTINY85|ATTINY8520PU',
      'STM32F103C8|STM32F103C8T6', 'PIC16F628A|PIC16F628AI/P', 'MAX485|MAX485ESA', 'TL431|TL431IDBZR', 'CD4017|CD4017BE', 'LM35|LM35CZ', 'PC817|PC817C', 'SRD05VDC|SRD05VDCSLC'];
    const other = ['LM35|LM350T', 'LM317|LM317LZ', '74LS10|74LS107', 'ATTINY13|ATTINY1306', 'ATMEGA328P|ATMEGA328PBAU', 'TLP521|TLP5214', 'MCR100|MCR1006', 'SS34|SS340', 'DS18B20|DS18B20PROB', 'IRF3205|IRF3205ZPBF', 'ESP32|ESP32C3'];
    const says = (pair: string) => isVariantOf(...(pair.split('|') as [string, string]));
    expect(same.filter((p) => !says(p))).toEqual([]);
    expect(other.filter(says)).toEqual([]);
  });

  it('read the whole number of a family', () => {
    expect(lookupComponent('DB3')?.category).toBe('Thyristors');
    expect(lookupComponent('DB37')).toMatchObject({ category: 'Connectors', subcategory: 'D-Sub' });
    expect(lookupComponent('FR407')).toBeNull();
    expect(lookupCanonical('AMS1117-3.3')).toMatchObject({ canonical: null, match: 'pattern', data: { subcategory: 'LDO Regulator' } });
  });

  it('know the polarity of the usual transistors', () => {
    const npn = ['BC237B', 'BC337-40', 'BC847C', 'BD139', 'BD241C', 'TIP31', 'TIP41C', 'MMBT3904', '2SC1815'];
    const pnp = ['BC327-25', 'BC557B', 'BC857B', 'BD138', 'BD242C', 'TIP32', 'TIP42C', 'MMBT3906', '2SA1015'];
    expect(npn.filter((c) => lookupComponent(c)?.subcategory !== 'BJT NPN')).toEqual([]);
    expect(pnp.filter((c) => lookupComponent(c)?.subcategory !== 'BJT PNP')).toEqual([]);
  });

  it('read the words of a description in any spelling', () => {
    expect(categorizeByDescription('DİRENÇ 10K')?.category).toBe('Resistors');
    expect(categorizeByDescription('10V 5A akım')).toBeNull();
    expect(categorizeByDescription('Step-Down Converter with built-in switch')).toMatchObject({ category: 'ICs', subcategory: 'Buck Converter' });
    expect(categorizeByDescription('7-segment display driver')?.category).not.toBe('LEDs');
    expect(categorizeByDescription('PPTC resettable fuse 500mA')).toBeNull();
    expect(categorizeByDescription('Vidalı Klemens')?.category).toBe('Connectors');
  });
});
