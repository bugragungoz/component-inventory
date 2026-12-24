import { describe, expect, it } from 'vitest';
import type { Component, ImportMode } from '../../api/types';
import { guessColumnMap, type RawRow } from '../../domain/importCore';
import { draftFromTable, draftFromTables, editRows, enrich, needsLook, sourceTable, totals } from './draft';
import { importRows, partLookup, planImport } from './plan';

const part = (id: number, part_code: string, quantity: number, extra: Partial<Component> = {}): Component => ({
  id, part_code, quantity, category: '', subcategory: '', package: '', manufacturer: '', mpn: '', location: '', preferred_supplier: '', voltage_max: null, current_max: null,
  resistance: '', tolerance: '', power_rating: null, description: '', datasheet_url: '', unit_price: null, notes: '', image_path: '', attributes: {}, custom_fields: {},
  created_at: '', updated_at: '', ...extra,
});
const stock = [part(1, 'LM358', 5), part(2, 'NE555', 20), part(3, 'BC547', 100), part(4, 'Lm7805', 4)];
const list = (rows: RawRow[], mode: ImportMode = 'add') => ({ ...draftFromTable(rows, guessColumnMap(rows), 'csv', 'x'), mode });
const lines = (...pairs: Array<[string, string]>) => pairs.map(([Code, Qty]) => ({ Code, Qty }));
const sent = (d: ReturnType<typeof list>, parts = stock) => importRows(d, parts).map((r) => `${r.part_code}=${r.quantity}`);

describe('a count of 0', () => {
  const rows = lines(['LM358', '0'], ['NE555', '3'], ['TL072', '0']);
  it('is set, and in a list that replaces everything the part stays', () => {
    expect(sent(list(rows, 'sync'))).toEqual(['LM358=0', 'NE555=3', 'TL072=0']);
    expect(sent(list(rows, 'replace'))).toEqual(['LM358=0', 'NE555=3', 'TL072=0']);
    expect(planImport(list(rows).rows, 'replace', stock).removed.map((r) => r.part_code)).toEqual(['BC547', 'Lm7805']);
  });
  it('adds nothing to a part that is there, and a new part still comes in', () => {
    const d = list(rows);
    expect(sent(d)).toEqual(['NE555=3', 'TL072=0']);
    const plan = planImport(d.rows, 'add', stock);
    expect([...plan.idle]).toEqual(['0.0']);
    expect(totals(d.rows, plan)).toMatchObject({ lines: 2, pieces: 3, unreadable: 0 });
  });
});

describe('a line without a count', () => {
  it('says so, and is never 0', () => {
    const d = list(lines(['LM358', ''], ['NE555', '3']), 'sync');
    expect(d.rows[0]).toMatchObject({ units: null, issues: [{ code: 'empty-count' }] });
    expect(sent(d)).toEqual(['NE555=3']);
  });
  it('of a list that has no counts at all leaves the count of a part as it is', () => {
    const d = list([{ Code: 'LM358', Place: 'A1' }, { Code: 'TL072', Place: 'A2' }], 'sync');
    expect(sent(d)).toEqual(['LM358=5', 'TL072=1']);
    expect(sent({ ...d, mode: 'add' })).toEqual(['LM358=1', 'TL072=1']);
    expect(d.rows.every(needsLook)).toBe(true);
  });
});

describe('now and after', () => {
  const rows = lines(['LM358', '3'], ['lm358', '4'], ['lm7805', '2'], ['TL072', '7'], ['X', 'çok']);
  const after = (d: ReturnType<typeof list>) => {
    const { stock: s } = planImport(d.rows, d.mode, stock);
    return d.rows.map((r) => [s.get(r.key)?.now, s.get(r.key)?.after]);
  };
  it('are the stock of the part, with every line of the same code', () => {
    expect(after(list(rows))).toEqual([[5, 12], [5, 12], [4, 6], [null, 7], [undefined, undefined]]);
    expect(after(list(rows, 'sync'))).toEqual([[5, 7], [5, 7], [4, 2], [null, 7], [undefined, undefined]]);
  });
  it('are there for a line that is not written, too', () => {
    const some = lines(['LM358', '3'], ['NE555', ''], ['BC547', '0']);
    const without = (mode: ImportMode) => editRows(list(some, mode), new Set(['0.0']), { include: false });
    expect(after(without('add'))).toEqual([[5, 5], [20, 20], [100, 100]]);
    expect(after(without('replace'))).toEqual([[5, 0], [20, 0], [100, 0]]);
    expect(after(editRows(list(lines(['LM358', '3'], ['LM358', '9']), 'sync'), new Set(['0.0']), { include: false }))).toEqual([[5, 9], [5, 9]]);
  });
});

describe('"Replace everything"', () => {
  it('names the parts that go, first those whose line is in the list', () => {
    const d = editRows(list(lines(['LM358', '3'], ['NE555', ''], ['BC547', '5']), 'replace'), new Set(['0.2']), { include: false });
    expect(planImport(d.rows, 'replace', stock).removed).toEqual([
      { part_code: 'NE555', quantity: 20, because: 'no-count' },
      { part_code: 'BC547', quantity: 100, because: 'left-out' },
      { part_code: 'Lm7805', quantity: 4, because: 'absent' },
    ]);
    expect(planImport(d.rows, 'sync', stock).removed).toEqual([]);
  });

  it('keeps what the list has no column for', () => {
    const own = [part(1, 'LM358', 5, { location: 'Box 1', package: 'DIP-8', notes: 'old', unit_price: 1.5, attributes: { gbw: '1 MHz' }, custom_fields: { cc_raf: 'A' }, category: 'Op-amps' })];
    const d = list([{ Code: 'LM358', Qty: '3', Notes: '' }], 'replace');
    const [row] = importRows({ ...d, rows: enrich(d.rows, [null]) }, own);
    expect(row).toMatchObject({ quantity: 3, location: 'Box 1', package: 'DIP-8', notes: '', unit_price: 1.5, attributes: { gbw: '1 MHz' }, custom_fields: { cc_raf: 'A' }, category: 'Op-amps' });
    expect(row!.suggested).not.toContain('package');
    expect(importRows({ ...d, mode: 'sync' }, own)[0]).toMatchObject({ location: '', package: '' });
  });
});

describe('what a part keeps when everything is replaced', () => {
  const book = (...sheets: Array<{ rows: RawRow[]; hidden?: boolean }>) => {
    const tables = sheets.map((s, i) => sourceTable(s.rows, `S${i}`, s.hidden));
    return { ...draftFromTables({ label: 'x', kind: 'xlsx' }, tables, guessColumnMap(sheets.flatMap((s) => s.rows), [{ col_key: 'cc_raf', col_label: 'Raf' }])), mode: 'replace' as const };
  };
  const own = [part(1, 'LM358', 5, { location: 'Box 1', custom_fields: { cc_raf: 'A' } })];

  it('does not depend on the columns of a sheet it is not on', () => {
    const others = [{ Code: 'NE555', Qty: '1', Location: 'Box 9', Raf: 'C' }];
    for (const hidden of [true, false]) {
      expect(importRows(book({ rows: lines(['LM358', '3']) }, { rows: others, hidden }), own)[0]).toMatchObject({ location: 'Box 1', custom_fields: { cc_raf: 'A' } });
    }
  });
  it('gives way to the sheet that says it, when the part is on two', () => {
    const rows = importRows(book({ rows: lines(['LM358', '3']) }, { rows: [{ Code: 'lm358', Qty: '1', Location: 'Box 9' }] }), own);
    expect(rows.map((r) => [r.location, r.custom_fields!.cc_raf])).toEqual([['', 'A'], ['Box 9', 'A']]);
  });
  it('takes a suggested category when it has none, as the review shows', () => {
    const d = list(lines(['BC547', '3']), 'replace');
    const [row] = importRows({ ...d, rows: enrich(d.rows, [null]) }, [part(3, 'BC547', 1, { category: 'Uncategorized' })]);
    expect(row).toMatchObject({ category: 'Transistors' });
    expect(row!.subcategory).not.toBe('');
  });
});

describe('a suggested subcategory', () => {
  const known = (rows: RawRow[], mode: ImportMode) => {
    const d = list(rows, mode);
    return { ...d, rows: enrich(d.rows, [null]) };
  };
  it('does not come without its category', () => {
    for (const mode of ['add', 'sync', 'replace'] as const) {
      const [row] = importRows(known(lines(['BC547', '3']), mode), [part(3, 'BC547', 1, { category: 'My box' })]);
      expect(row!.subcategory).toBe('');
      expect(row!.suggested).not.toContain('subcategory');
    }
    expect(importRows(known([{ Code: 'BC547', Qty: '3', Category: 'My box' }], 'add'), [])[0]).toMatchObject({ category: 'My box', subcategory: '' });
    expect(importRows(known(lines(['BC547', '3']), 'add'), [part(3, 'BC547', 1, { category: 'Transistors' })])[0]!.subcategory).not.toBe('');
  });
});

describe('a line the database would refuse', () => {
  it('is marked and not sent, so it cannot stop the others', () => {
    const long = Array.from({ length: 40 }, (_, i) => `C${i + 1}`).join(', ');
    const d = list(lines([long, '40'], ['LM358', '1000000'], ['NE555', '1']));
    expect(d.rows.map(needsLook)).toEqual([true, true, false]);
    expect(sent(d)).toEqual(['NE555=1']);
    expect(totals(d.rows, planImport(d.rows, 'add', stock))).toMatchObject({ lines: 1, unreadable: 2 });
    expect(sent(editRows(d, new Set(['0.1']), { units: 999_999 }))).toEqual(['LM358=999999', 'NE555=1']);
  });
});

describe('partLookup', () => {
  const find = partLookup([part(3, 'NE555', 5), part(7, 'ne555', 2), part(9, 'Lm7805', 4)]);
  it('finds the exact code first, else one that differs only in case, the oldest part, as the import writes it', () => {
    expect(find('ne555')?.id).toBe(7);
    expect(find('NE555')?.id).toBe(3);
    expect(find('Ne555')?.id).toBe(3);
    expect(find(' lm7805 ')?.quantity).toBe(4);
    expect(find('BC547')).toBeNull();
  });
});

it('two parts whose codes differ only in case each get their own count', () => {
  const both = [part(1, '10m', 5), part(2, '10M', 3)];
  for (const mode of ['sync', 'replace'] as const) {
    const d = list(lines(['10m', '6'], ['10M', '4']), mode);
    const plan = planImport(d.rows, mode, both);
    expect([...plan.stock.values()]).toEqual([{ now: 5, after: 6 }, { now: 3, after: 4 }]);
    expect(plan.removed).toEqual([]);
    expect(sent(d, both)).toEqual(['10m=6', '10M=4']);
  }
  // A code that only one part has takes both spellings, and so does a new one.
  expect(planImport(list(lines(['ne555', '1'], ['NE555', '2'], ['tl072', '1'], ['TL072', '1'])).rows, 'add', stock).fresh).toBe(1);
});
