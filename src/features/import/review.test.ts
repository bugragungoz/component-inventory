// The life of a review: what opens it, what closes it, and what is left of it afterwards.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api/commands';
import { AppError } from '../../api/invoke';
import type { AppSettings, Component, ImportRequest, ImportResult } from '../../api/types';
import { confirmQueue } from '../../state/dialogs';
import { components } from '../../state/inventory';
import { settings } from '../../state/settings';
import { toasts } from '../../state/toasts';
import { applyDraft, applying, findEarlier, lastImport, lastUndo, undoImport } from './apply';
import { changeLines, closeReview, openDeepLinks, openFiles, pendingDraft, readErrors, remap, setMode, waitingCount } from './sources';

const result = (n: number): ImportResult => ({ batch_id: n, created: 1, updated: 0, unchanged: 0, removed: 0, pieces: 5, backup_file: '' });
const link = (name: string, qty = 5) => `component-inventory://import?d=${Buffer.from(JSON.stringify({
  format: 'cinv', version: 1, source: { site: 'motorobit', kind: 'order', url: '' }, items: [{ name, code: '', qty }],
})).toString('base64url')}`;
const file = (name: string, text: string) => new File([text], name);
const list = (code: string, name = `${code}.csv`) => file(name, `Part Code;Quantity\n${code};5\n`);
const open = () => pendingDraft.value?.rows.map((r) => r.part_code).join() ?? null;
const later = () => new Promise((r) => setTimeout(r, 0));

let sent: ImportRequest[] = [];
let links: string[] = [];
const arrive = (...urls: string[]) => {
  links.push(...urls);
  return openDeepLinks();
};

beforeEach(() => {
  sent = [];
  links = [];
  vi.spyOn(api, 'takeDeepLinks').mockImplementation(async () => links.splice(0));
  vi.spyOn(api, 'lookupLibrary').mockImplementation(async (codes) => codes.map(() => null));
  vi.spyOn(api, 'applyImport').mockImplementation(async (r) => {
    sent.push(r);
    return result(sent.length);
  });
  for (const k of ['listComponents', 'projectUsage', 'listCustomColumns'] as const) vi.spyOn(api, k).mockResolvedValue([]);
});

afterEach(async () => {
  while (pendingDraft.value) {
    closeReview();
    await later();
  }
  lastImport.value = null;
  lastUndo.value = null;
  toasts.value = [];
  confirmQueue.value = [];
  components.value = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('an import that was written', () => {
  it('closes its review for good and leaves its result', async () => {
    await openFiles([list('LM358')]);
    await Promise.all([applyDraft(), applyDraft()]);
    expect(sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ source_label: 'LM358.csv', mode: 'add', rows: [{ part_code: 'LM358', quantity: 5 }] });
    expect(pendingDraft.value).toBeNull();
    expect(lastImport.value).toMatchObject({ label: 'LM358.csv', pieces: 5, result: { batch_id: 1 }, undone: null });
    await applyDraft();
    expect(sent.length).toBe(1);
  });

  it('stays closed when a look-up answers late', async () => {
    await openFiles([list('LM358')]);
    let answer: () => void = () => {};
    vi.mocked(api.lookupLibrary).mockImplementation((codes) => new Promise((r) => { answer = () => r(codes.map(() => null)); }));
    const again = remap({ ...pendingDraft.value!.table!.map });
    closeReview();
    answer();
    await again;
    expect(pendingDraft.value).toBeNull();
  });

  it('lets the next list open, and keeps its result beside it', async () => {
    await arrive(link('NE555 Timer'));
    await arrive(link('LM358 Opamp'));
    expect([open(), waitingCount.value]).toEqual(['NE555', 1]);
    await applyDraft();
    await later();
    expect([open(), waitingCount.value]).toEqual(['LM358', 0]);
    expect(lastImport.value?.result.batch_id).toBe(1);
  });

  it('that failed stays open with everything in it', async () => {
    vi.mocked(api.applyImport).mockRejectedValueOnce(new AppError('database', 'locked'));
    await openFiles([list('LM358')]);
    await changeLines(['0.0'], { units: 7 });
    await applyDraft();
    expect(pendingDraft.value?.rows[0]?.units).toBe(7);
    expect([lastImport.value, applying.value]).toEqual([null, 0]);
    expect(toasts.value.length).toBe(1);
    await applyDraft();
    expect(sent[0]?.rows[0]?.quantity).toBe(7);
  });

  it('names the line that the database refused', async () => {
    vi.mocked(api.applyImport).mockRejectedValueOnce(new AppError('invalid_row', 'the part code is ...', 1));
    await openFiles([file('a.csv', 'Part Code;Quantity\nLM358;5\nBAD;\nNE555;3\n')]);
    await applyDraft();
    // Of the lines that were sent it is the second, on the screen it is the third.
    expect(toasts.value[0]?.message).toContain('3');
    expect(toasts.value[0]?.message).toContain('NE555');
    expect(pendingDraft.value).not.toBeNull();
  });

  it('asks before it replaces everything, and writes nothing when the answer is no', async () => {
    components.value = [{ id: 1, part_code: 'BC547', quantity: 9, custom_fields: {}, attributes: {} } as unknown as Component];
    await openFiles([list('LM358')]);
    setMode('replace');
    const first = applyDraft();
    await later();
    expect(confirmQueue.value[0]?.body).toContain('BC547');
    confirmQueue.value[0]!.resolve(false);
    await first;
    expect([sent.length, open()]).toEqual([0, 'LM358']);
    const second = applyDraft();
    await later();
    confirmQueue.value[0]!.resolve(true);
    await second;
    expect([sent[0]?.mode, open()]).toEqual(['replace', null]);
  });
});

describe('several lists', () => {
  it('dropped together open one after another, and one that cannot be read is named', async () => {
    await openFiles([list('A1'), file('photo.png', 'x'), list('B2'), list('C3')]);
    expect([open(), waitingCount.value]).toEqual(['A1', 3]);
    closeReview();
    await later();
    await later();
    expect([open(), waitingCount.value]).toEqual(['B2', 1]);
    expect(readErrors.value.map((e) => e.name)).toEqual(['photo.png']);
    closeReview();
    await later();
    expect([open(), waitingCount.value]).toEqual(['C3', 0]);
  });

  it('from the extension do not take the place of a file that is being read', async () => {
    const reading = openFiles([list('A1')]);
    await arrive(link('NE555 Timer'));
    await reading;
    expect([open(), waitingCount.value]).toEqual(['A1', 1]);
  });
});

describe('the same link again', () => {
  it('in the same moment is one review', async () => {
    const a = link('NE555 Timer');
    await arrive(a, a);
    await arrive(a);
    expect([open(), waitingCount.value]).toEqual(['NE555', 0]);
    closeReview();
    await later();
    expect(open()).toBeNull();
  });

  it('opens again after Cancel', async () => {
    const a = link('NE555 Timer');
    await arrive(a);
    closeReview();
    await arrive(a);
    expect(open()).toBe('NE555');
  });

  it('while its review is open says so and does not wait to be booked twice', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const a = link('NE555 Timer');
    await arrive(a);
    vi.setSystemTime(Date.now() + 60_000);
    toasts.value = [];
    await arrive(a);
    expect([waitingCount.value, toasts.value.length]).toEqual([0, 1]);
  });
});

describe('a list from the extension while such lists are switched off', () => {
  afterEach(() => { settings.value = null; });
  it('is not opened, and not lost when the owner switches them on', async () => {
    const stored = vi.spyOn(api, 'updateSettings').mockImplementation(async (patch) => ({ ...settings.value!, ...patch }));
    settings.value = { browser_links: false } as AppSettings;
    await arrive(link('NE555 Timer'));
    expect([open(), waitingCount.value, toasts.value.length]).toEqual([null, 0, 1]);
    await toasts.value[0]!.onAction!();
    expect(stored).toHaveBeenCalledWith({ browser_links: true });
    expect(open()).toBe('NE555');
  });

  it('is offered once however often it is sent, and again when the switch cannot be stored', async () => {
    vi.spyOn(api, 'updateSettings').mockRejectedValueOnce(new Error('disk full')).mockImplementation(async (patch) => ({ ...settings.value!, ...patch }));
    settings.value = { browser_links: false } as AppSettings;
    const a = link('NE555 Timer');
    await arrive(a);
    await arrive(a);
    expect(toasts.value.filter((x) => x.onAction).length).toBe(1);
    // The snackbar closes a notice before it runs its action.
    const press = async () => {
      const n = toasts.value.find((x) => x.onAction)!;
      toasts.value = toasts.value.filter((x) => x !== n);
      await n.onAction!();
    };
    await press();
    expect([open(), toasts.value.filter((x) => x.onAction).length]).toEqual([null, 1]);
    await press();
    expect([open(), waitingCount.value]).toEqual(['NE555', 0]);
  });
});

describe('undo', () => {
  const undone = { batch_id: 1, reverted: 0, deleted: 1, restored: 0, notes: [], backup_file: '' };
  it('of the import on the screen changes its result, of another one it is told apart', async () => {
    vi.spyOn(api, 'undoImport').mockImplementation(async (id) => ({ ...undone, batch_id: id }));
    await openFiles([list('LM358')]);
    await applyDraft();
    await undoImport(1, 'LM358.csv');
    expect(lastImport.value?.undone).toMatchObject({ deleted: 1 });
    expect(lastUndo.value).toBeNull();
    await undoImport(7, 'old.csv');
    expect(lastUndo.value).toMatchObject({ label: 'old.csv', result: { batch_id: 7 } });
  });
});

describe('a list that came in before', () => {
  const batch = (id: number, extra = {}) => ({ id, created_at: '2026-10-03 10:00:00', source_label: 'Motorobit', source_kind: 'link', mode: 'add' as const, row_count: 3, created: 1, updated: 2, removed: 0, pieces: 9, status: 'applied' as const, undone_at: null, backup_file: '', ...extra });
  const item = (part_code: string, qty_before: number, qty_after: number) => ({ part_code, component_id: 1, action: 'updated', qty_before, qty_after });
  const rows = 'Part Code;Quantity\nLM358;5\nne555;3\nTL072;1\n';

  it('is found by its codes and counts', async () => {
    vi.spyOn(api, 'listImports').mockResolvedValue([batch(3, { status: 'undone' }), batch(2), batch(1, { row_count: 400 })]);
    const get = vi.spyOn(api, 'getImport').mockResolvedValue({ batch: batch(2), items: [item('LM358', 2, 7), item('NE555', 10, 13), item('TL072', 0, 1)] });
    await openFiles([file('a.csv', rows)]);
    expect(await findEarlier(pendingDraft.value!)).toMatchObject({ same: 3, of: 3, batch: { id: 2 } });
    expect(get.mock.calls).toEqual([[2]]);
  });

  it('is not one with other counts, and "Set counts" is compared by what it set', async () => {
    vi.spyOn(api, 'listImports').mockResolvedValue([batch(2), batch(1, { mode: 'sync' })]);
    vi.spyOn(api, 'getImport').mockImplementation(async (id) => ({ batch: batch(id), items: [item('LM358', 40, 5), item('NE555', 10, 3), item('TL072', 1, 1)] }));
    await openFiles([file('a.csv', rows)]);
    expect(await findEarlier(pendingDraft.value!)).toMatchObject({ same: 3, batch: { id: 1 } });
    await changeLines(['0.0'], { units: 6 });
    await changeLines(['0.1'], { units: 6 });
    expect(await findEarlier(pendingDraft.value!)).toBeNull();
  });
});
