import { describe, expect, it } from 'vitest';
import { guessColumnMap } from '../../domain/importCore';
import { tableFromJson } from './parsers';

const rowsFromJson = (text: string) => tableFromJson(text)?.rows ?? null;

describe('rowsFromJson', () => {
  it('reads a plain array of parts (the old app and this app export this)', () => {
    const text = JSON.stringify([
      { part_code: '1N4007', category: 'Diodes', quantity: 136, voltage_max: 1000, location: 'Kutu 1', datasheet_url: null },
      { part_code: 'LM358', category: 'ICs', quantity: 4, attributes: { gbw: '1 MHz' } },
    ]);
    const rows = rowsFromJson(text)!;
    expect(rows).toEqual([
      { part_code: '1N4007', category: 'Diodes', quantity: '136', voltage_max: '1000', location: 'Kutu 1', datasheet_url: '' },
      { part_code: 'LM358', category: 'ICs', quantity: '4' },
    ]);
    const map = guessColumnMap(rows);
    expect(map.part_code).toBe('part_code');
    expect(map.quantity).toBe('quantity');
  });

  it('finds the list under a known key and skips what is not an object', () => {
    const text = JSON.stringify({ exported: '2026-10-03', components: [{ part_code: 'BC547', quantity: 48 }, 'x', null, [1]] });
    expect(rowsFromJson(text)).toEqual([{ part_code: 'BC547', quantity: '48' }]);
  });

  it('takes a byte order mark', () => {
    expect(rowsFromJson('﻿[{"part_code":"R1","quantity":2}]')).toEqual([{ part_code: 'R1', quantity: '2' }]);
  });

  it('is null for text that is not a list of parts', () => {
    expect(rowsFromJson('{"format":"other"}')).toBeNull();
    expect(rowsFromJson('not json')).toBeNull();
    expect(rowsFromJson('42')).toBeNull();
  });
});
