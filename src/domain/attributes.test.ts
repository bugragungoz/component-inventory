import { describe, expect, it } from 'vitest';
import en from '../locales/en.json';
import { ATTRIBUTE_SCHEMAS, detectSchemaKey, optionLabelKey } from './attributes';
import { TAXONOMY } from './taxonomy';

describe('parameters of a category', () => {
  it('are chosen by the name, never by a piece of it', () => {
    expect(detectSchemaKey('Mechanical', 'Screw / Nut')).toBeNull();
    expect(detectSchemaKey('ICs', 'LED Driver')).toBeNull();
    expect(detectSchemaKey('Modules', 'Sensor Board')).toBeNull();
    expect(detectSchemaKey('Mechanical', 'Enclosure for sensors')).toBeNull();
    expect(detectSchemaKey('ICs', '')).toBeNull();
  });

  it('exist for op-amps, comparators, regulators and microcontrollers', () => {
    for (const sub of ['Op-Amp', 'Op-Amps', 'Comparator', 'Instrumentation Amplifier']) expect(detectSchemaKey('ICs', sub), sub).toBe('opamp');
    for (const sub of ['Voltage Regulator', 'Linear Regulator', 'LDO Regulator', 'Switching Regulator', 'Buck Converter', 'Boost Converter', 'DC-DC Converter']) {
      expect(detectSchemaKey('ICs', sub), sub).toBe('voltage_regulator');
    }
    expect(detectSchemaKey('ICs', 'Microcontroller')).toBe('mcu');
    expect(detectSchemaKey('Microcontrollers', 'PIC')).toBe('mcu');
  });

  it('are the ones of the subcategory where they differ', () => {
    expect(detectSchemaKey('Transistors', 'BJT NPN - HV')).toBe('bjt');
    expect(detectSchemaKey('Transistors', 'Darlington PNP')).toBe('bjt');
    expect(detectSchemaKey('Transistors', 'MOSFET P-Channel - HC')).toBe('mosfet');
    expect(detectSchemaKey('Transistors', 'IGBT')).toBe('igbt');
    expect(detectSchemaKey('Transistors', '')).toBeNull();
    expect(detectSchemaKey('Diodes', 'Zener')).toBe('zener');
    expect(detectSchemaKey('Diodes', 'Schottky')).toBe('diode');
    expect(detectSchemaKey('diyot', 'zener')).toBe('zener');
    expect(detectSchemaKey('LEDs', 'RGB')).toBe('led');
    expect(detectSchemaKey('LEDs', 'Photodiode / Phototransistor')).toBeNull();
  });

  it('point at schemas that exist, and every schema is used', () => {
    const used = new Set(TAXONOMY.flatMap((c) => ['', ...c.subcategories.map((s) => s.name)].map((s) => detectSchemaKey(c.name, s))));
    used.delete(null);
    expect([...used].sort()).toEqual(Object.keys(ATTRIBUTE_SCHEMAS).sort());
  });

  it('have a text for every choice that is a word', () => {
    const options = Object.values(ATTRIBUTE_SCHEMAS).flatMap((s) => s.fields.flatMap((f) => f.options ?? [])).filter(Boolean);
    const texts = en.attr.option as Record<string, string>;
    const same = ['NPN', 'PNP', 'TVS', 'PIN', 'IR', 'UV', 'LDO', 'I2C', 'SPI', 'UART', '1-Wire', 'PWM', 'CAN'];
    expect([...new Set(options)].filter((o) => !same.includes(o) && !texts[o])).toEqual([]);
    expect(optionLabelKey('Red')).toBe('attr.option.Red');
  });
});
