import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { bomFromSchematic, buildOverlayModel, partKey, referenceList, worldPointFromLibLocal, type Placement } from './kicad';

const fixture = (name: string) => fs.readFileSync(path.resolve(__dirname, '../../test-fixtures/kicad', name), 'utf8');
const stock = (...codes: string[]) => codes.map((part_code, i) => ({ id: i + 1, part_code, category: '' }));
const sym = (reference: string, value: string, lib = 'Device:R', more = '', marks = '(in_bom yes) (dnp no)') => `(symbol (lib_id "${lib}") (at 10 20 0) (unit 1) ${marks} (uuid "${reference}-${value}")
  (property "Reference" "${reference}" (at 0 0 0)) (property "Value" "${value}" (at 0 0 0)) ${more})`;
const sheet = (...symbols: string[]) => `(kicad_sch (version 20231120) (uuid "root") ${symbols.join('\n')})`;
const counts = (src: string, parts: ReturnType<typeof stock>, sheets?: Map<string, string>) =>
  Object.fromEntries(bomFromSchematic(src, parts, sheets)!.matches.map((m) => [m.part_code, m.qty]));

describe('values and codes', () => {
  it('compares values by their size: 4.7k is not 47K', () => {
    expect(counts(sheet(sym('R1', '4.7k'), sym('C1', '2.2uF', 'Device:C'), sym('R2', '1.5k')), stock('47K', '22UF', '15K'))).toEqual({});
  });
  it('reads every way to write a value as the same value', () => {
    expect(counts(sheet(sym('R1', '4k7'), sym('R2', '4.7k'), sym('R3', '4,7k'), sym('R4', '4700'), sym('R5', '4.7 kΩ'), sym('R6', '4K7')), stock('4.7K'))).toEqual({ '4.7K': 6 });
    expect(counts(sheet(sym('C1', '100n', 'Device:C'), sym('C2', '0.1uF', 'Device:C'), sym('C3', '100 nF', 'Device:C'), sym('C4', '0,1µF', 'Device:C')), stock('100NF'))).toEqual({ '100NF': 4 });
    expect(counts(sheet(sym('C1', '10uF/25V', 'Device:C'), sym('C2', '10u 25V', 'Device:C')), stock('10UF 25V', '10UF'))).toEqual({ '10UF 25V': 2 });
    expect(counts(sheet(sym('R1', '0R1'), sym('R2', '100'), sym('Y1', '16 MHz', 'Device:Crystal'), sym('D1', '5V1', 'Device:D_Zener')), stock('0.1R', '100R', '16MHZ', '5.1V'))).toEqual({ '0.1R': 1, '100R': 1, '16MHZ': 1, '5.1V': 1 });
  });
  it('keeps milli and mega apart', () => {
    expect(counts(sheet(sym('R1', '1M'), sym('R2', '1m'), sym('R3', '1Meg')), stock('1M'))).toEqual({ '1M': 2 });
    expect(counts(sheet(sym('C1', '10mF', 'Device:C')), stock('10MF'))).toEqual({});
  });
  it('does not take a type number for a value, nor a thousand for a fraction', () => {
    expect(counts(sheet(sym('C1', '1n6', 'Device:C'), sym('C2', '2n7', 'Device:C')), stock('1N60', '2N7000', '2N70'))).toEqual({});
    expect(counts(sheet(sym('R1', '4.700')), stock('4.7R', '4700'))).toEqual({});
    expect(counts(sheet(sym('C1', '104', 'Device:C')), stock('104PF', '100NF'))).toEqual({});
    expect(partKey('1N4740')).not.toBe(partKey('1N474'));
  });
  it('compares codes without case, spaces and dashes, but with a point between digits', () => {
    expect(partKey('LM-7805')).toBe(partKey('lm 7805'));
    expect(partKey('AMS1117-3.3')).not.toBe(partKey('AMS1117-33'));
    expect(partKey('AMS1117 3,3')).toBe(partKey('AMS1117-3.3'));
  });
  it('takes no trimmer for a resistor, and prefers the code that is written the same way', () => {
    const kept = (part_code: string, category: string, id: number) => ({ id, part_code, category });
    const parts = [kept('10K', 'Potentiometers', 1), kept('4.7K', 'Resistors', 2), kept('4K7', 'Resistors', 3), kept('100N', 'Capacitors', 4)];
    expect(counts(sheet(sym('R1', '10k')), parts)).toEqual({});
    expect(counts(sheet(sym('RV1', '10k')), parts)).toEqual({ '10K': 1 });
    expect(counts(sheet(sym('TR1', '10k')), parts)).toEqual({ '10K': 1 });
    expect(counts(sheet(sym('R1', '4k7'), sym('R2', '4.7k')), parts)).toEqual({ '4K7': 1, '4.7K': 1 });
    expect(counts(sheet(sym('L1', '100n', 'Device:L')), parts)).toEqual({});
  });
  it('goes by the value, not by the symbol it was drawn with', () => {
    expect(counts(sheet(sym('Q1', 'BC337', 'Transistor_BJT:BC547')), stock('BC547'))).toEqual({});
    expect(counts(sheet(sym('Q1', 'BC337', 'Transistor_BJT:BC547')), stock('BC547', 'BC337'))).toEqual({ BC337: 1 });
    expect(counts(sheet(sym('Q1', '~', 'Transistor_BJT:BC547'), sym('Q2', '', 'Transistor_BJT:BC547')), stock('BC547'))).toEqual({ BC547: 2 });
  });
});

describe('counting the parts of a schematic', () => {
  it('counts a part with several units once', () => {
    expect(counts(fixture('mixer.kicad_sch'), stock('LM358'))).toEqual({ LM358: 1 });
  });
  it('leaves out what KiCad marks as not populated or not in the bill of materials, and names it', () => {
    const src = sheet(sym('R1', '10k'), sym('R3', '10k', 'Device:R', '', '(in_bom yes) (dnp yes)'), sym('R2', '10k', 'Device:R', '', '(in_bom no) (dnp no)'));
    expect(bomFromSchematic(src, stock('10K'))).toMatchObject({ symbols: 3, parts: 1, matches: [{ qty: 1, refs: ['R1'] }], unmatched: [], excluded: ['R2', 'R3'] });
  });
  it('keeps every reference, in order', () => {
    const r = bomFromSchematic(sheet(...Array.from({ length: 20 }, (_, i) => sym(`C${20 - i}`, '100nF', 'Device:C'))), stock('100NF'))!;
    expect(r.matches[0]!.refs).toEqual(Array.from({ length: 20 }, (_, i) => `C${i + 1}`));
    expect(r.unmatched).toEqual([]);
  });
  it('lists what is not in stock by value', () => {
    expect(bomFromSchematic(sheet(sym('R1', '4k7'), sym('R2', '4.7k'), sym('U1', 'NE555')), stock('10K'))).toMatchObject({
      matches: [],
      unmatched: [{ value: '4k7', qty: 2, refs: ['R1', 'R2'] }, { value: 'NE555', qty: 1, refs: ['U1'] }],
    });
  });
  it('reads past a bracket in a text', () => {
    const note = (t: string) => `(property "Note" "${t}" (at 0 0 0))`;
    expect(counts(sheet(sym('R1', '10k', 'Device:R', note('1% (Vishay')), sym('R2', '10k')), stock('10K'))).toEqual({ '10K': 2 });
    expect(counts(sheet(sym('R1', '10k', 'Device:R', note('b) \\"(dnp yes)\\"')), sym('R2', '10k')), stock('10K'))).toEqual({ '10K': 2 });
  });
  it('counts symbols without a number and numbers used twice, and names them', () => {
    const r = bomFromSchematic(fixture('draft.kicad_sch'), stock('10K', 'LM358'))!;
    // Three amplifiers of an LM358 with two each: two packages.
    expect(r).toMatchObject({
      symbols: 10,
      parts: 9,
      matches: [{ part_code: '10K', qty: 5 }, { part_code: 'LM358', qty: 2 }],
      unnumbered: ['R?', 'R?', 'R?', 'U?', 'U?'],
      doubled: ['R1', 'R2'],
    });
    expect(r.unmatched.map((u) => [u.value, u.refs])).toEqual([['1k', ['R?']], ['47k', ['R1']]]);
  });
  it('writes long lists of references short, and says when a note cannot hold them all', () => {
    expect(referenceList(['C1', 'C2', 'C3', 'C4', 'C7', 'C8', 'R1', 'U?', 'U?', 'U?'])).toBe('C1-C4, C7, C8, R1, U?, U?, U?');
    const many = Array.from({ length: 300 }, (_, i) => `R${i * 2 + 1}`);
    expect(referenceList(many).split(', ')).toHaveLength(300);
    expect(referenceList(many, 1000).length).toBeLessThanOrEqual(1000);
    expect(referenceList(many, 1000)).toMatch(/, R\d+, \.\.\.$/);
  });
  it('does not read half a file', () => {
    expect(bomFromSchematic(fixture('draft.kicad_sch').slice(0, 9000), stock('10K'))).toBeNull();
    expect(bomFromSchematic('(kicad_pcb (version 20240108))', stock('10K'))).toBeNull();
  });
});

describe('sheets', () => {
  /** References by value as KiCad's own parts list has them (kicad-cli sch export bom --exclude-dnp). */
  const kicadList = (name: string) =>
    fixture(name).trim().split('\n').slice(1).map((line) => {
      const [refs, value, qty] = [...line.matchAll(/"([^"]*)"/g)].map((m) => m[1]!);
      return { refs: refs!.split(','), value: value!, qty: Number(qty) };
    });
  const files = (...names: string[]) => new Map(names.map((n) => [n, fixture(n)]));

  it('counts the same parts as KiCad, a sheet that is used twice both times', () => {
    const expected = kicadList('mixer.bom.csv');
    const values = [...new Set(expected.map((l) => l.value))];
    const r = bomFromSchematic(fixture('mixer.kicad_sch'), [], files('channel.kicad_sch', 'power.kicad_sch', 'option.kicad_sch'))!;
    const refsOf = (value: string) => expected.filter((l) => partKey(l.value, 'Ω') === partKey(value, 'Ω') || partKey(l.value, 'F') === partKey(value, 'F')).flatMap((l) => l.refs).sort();
    expect(r.parts).toBe(expected.reduce((a, l) => a + l.qty, 0));
    expect(r.unmatched.flatMap((u) => u.refs).sort()).toEqual(expected.flatMap((l) => l.refs).sort());
    for (const u of r.unmatched) expect([u.value, [...u.refs].sort()]).toEqual([u.value, refsOf(u.value)]);
    expect(values).toContain('4,7k');
    expect(r).toMatchObject({ missingSheets: [], excluded: ['C202', 'C302', 'R6', 'R7', 'R501'], unnumbered: [], doubled: [] });
  });
  it('names the sheets whose files are not there', () => {
    expect(bomFromSchematic(fixture('mixer.kicad_sch'), [])!.missingSheets).toEqual([
      { name: 'Left channel', file: 'channel.kicad_sch' },
      { name: 'Right channel', file: 'channel.kicad_sch' },
      { name: 'Power', file: 'power.kicad_sch' },
    ]);
    expect(bomFromSchematic(fixture('mixer.kicad_sch'), [], files('channel.kicad_sch'))!.missingSheets).toEqual([{ name: 'Power', file: 'power.kicad_sch' }]);
  });
  it('reads the numbers of KiCad 6, which the first file holds', () => {
    const r = bomFromSchematic(fixture('six.kicad_sch'), [], files('six-channel.kicad_sch'))!;
    expect(r.unmatched.map((u) => ({ refs: u.refs, value: u.value, qty: u.qty })).sort((a, b) => a.refs[0]!.localeCompare(b.refs[0]!))).toEqual(kicadList('six.bom.csv'));
    expect(r.excluded).toEqual(['R2']);
  });
  it('counts a sheet that is opened on its own once', () => {
    expect(counts(fixture('channel.kicad_sch'), stock('10K', '4K7', '100NF', 'LM358'))).toEqual({ '10K': 1, '4K7': 1, '100NF': 1, LM358: 1 });
  });
  it('is not caught in a sheet that holds itself', () => {
    const self = sheet(sym('R1', '10k'), '(sheet (uuid "a") (property "Sheetname" "Again") (property "Sheetfile" "sub/self.kicad_sch"))');
    expect(bomFromSchematic(self, stock('10K'), new Map([['self.kicad_sch', self]]))).toMatchObject({ parts: 2, doubled: ['R1'], missingSheets: [{ name: 'Again' }] });
  });
});

describe('the schematic view', () => {
  const none = new Map<number, { needed: number; stock: number }>();
  const src = `(kicad_sch (version 20231120)
    (lib_symbols (symbol "Device:R"
      (symbol "R_0_1" (rectangle (start -1 -2.5) (end 1 2.5)))
      (symbol "R_1_1" (pin passive line (at 0 3.8 270) (length 1.3)) (pin passive line (at 0 -3.8 90) (length 1.3)))
      (symbol "R_2_1" (circle (center 0 0) (radius 5)))
      (symbol "R_1_2" (circle (center 0 0) (radius 5)))))
    ${sym('R1', '10k')}
    (wire (pts (xy 10 16.2) (xy 10 5) (xy 30 5)) (stroke (width 0)) (uuid "w-1")))`;

  it('draws the shared piece of a symbol and the piece of its unit', () => {
    const m = buildOverlayModel(src, [], none)!;
    expect(m.symbols).toHaveLength(6);
    expect(m.wires).toHaveLength(2);
    // The upper pin ends where the wire starts.
    expect(m.symbols[4]).toMatchObject({ x1: m.wires[0]!.x1, y1: expect.closeTo(m.wires[0]!.y1) as number });
  });
  it('draws the symbols of KiCad 6 and newer', () => {
    for (const name of ['mixer.kicad_sch', 'channel.kicad_sch', 'six.kicad_sch']) {
      const m = buildOverlayModel(fixture(name), [], none)!;
      expect(m.symbols.length, name).toBeGreaterThan(m.markers.length * 4);
      const all = [...m.symbols, ...m.wires].flatMap((l) => [[l.x1, l.y1], [l.x2, l.y2]] as const);
      expect(all.every(([x, y]) => x >= 0 && y >= 0 && x <= m.width && y <= m.height), name).toBe(true);
    }
  });
  it('turns first and mirrors then, as KiCad 10 draws the twelve positions', () => {
    const at = (mirror: '' | 'x' | 'y') =>
      [0, 90, 180, 270].map((rot) => {
        const p = worldPointFromLibLocal({ x: 0, y: 0, rot, mirrorX: mirror === 'x', mirrorY: mirror === 'y' } as Placement, 1, 2);
        return [Math.round(p.x), Math.round(p.y)];
      });
    expect(at('')).toEqual([[1, -2], [-2, -1], [-1, 2], [2, 1]]);
    expect(at('x')).toEqual([[1, 2], [-2, 1], [-1, -2], [2, -1]]);
    expect(at('y')).toEqual([[-1, -2], [2, -1], [1, 2], [-2, 1]]);
  });
  it('marks each part by the stock for all boards', () => {
    const parts = [{ id: 7, part_code: '10K', category: 'Resistors' }];
    const status = (bom: typeof none, marks?: string) => buildOverlayModel(marks ? src.replace('(in_bom yes) (dnp no)', marks) : src, parts, bom)!.markers[0]!.status;
    expect(status(new Map([[7, { needed: 5, stock: 5 }]]))).toBe('ok');
    expect(status(new Map([[7, { needed: 10, stock: 5 }]]))).toBe('short');
    expect(status(none)).toBe('extra');
    expect(status(none, '(dnp yes)')).toBe('excluded');
    expect(buildOverlayModel(src, [], none)!.markers[0]).toMatchObject({ reference: 'R1', value: '10k', status: 'unknown' });
  });
  it('shows the sheets with their names, and no supply symbols', () => {
    const m = buildOverlayModel(fixture('mixer.kicad_sch'), [], none)!;
    expect(m.sheets.map((s) => s.name)).toEqual(['Left channel', 'Right channel', 'Power', 'Option']);
    expect(m.markers.some((x) => x.reference.startsWith('#'))).toBe(false);
  });
});
