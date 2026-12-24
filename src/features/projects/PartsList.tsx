/**
 * The parts list of a project: adding a part from the keyboard, the count for one board, the note of
 * a line (a schematic writes its references there), and what all boards need against the stock.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api } from '../../api/commands';
import type { BomRow, Component, Project } from '../../api/types';
import { Button } from '../../components/Button';
import { TextField } from '../../components/Field';
import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/IconButton';
import { Badge } from '../../components/Misc';
import { parseUserQuantity } from '../../domain/number';
import { fold, matchesAll } from '../../domain/search';
import { subcategoryIcon } from '../../domain/taxonomy';
import { formatNumber, locale, t } from '../../i18n';
import { categoryOf, components } from '../../state/inventory';
import { toast } from '../../state/toasts';
import { detailId, view } from '../../state/ui';
import { errorMessage } from '../inventory/labels';
import { toastUndo } from './state';
import { useAutosave } from './useAutosave';

const SHOWN = 8;

/** Parts that match, those whose code starts with the words first. */
function matching(query: string): Component[] {
  const q = fold(query.trim());
  if (!q) return [];
  const rank = (c: Component): number => {
    const code = fold(c.part_code);
    return code === q ? 0 : code.startsWith(q) ? 1 : code.includes(q) ? 2 : 3;
  };
  return components.value.filter((c) => matchesAll(fold(`${c.part_code} ${c.description} ${c.mpn}`), query)).sort((a, b) => rank(a) - rank(b));
}

export function AddLine({ project, onAdded }: { project: Project; onAdded: () => void }) {
  const [query, setQuery] = useState('');
  const [qty, setQty] = useState('1');
  const [picked, setPicked] = useState<Component | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const listId = useId();

  const found = useMemo(() => (picked ? [] : matching(query)), [query, picked, components.value]);
  const shown = open ? found.slice(0, SHOWN) : [];
  const field = (name: 'part' | 'count') => form.current!.querySelector<HTMLInputElement>(`[name=${name}]`)!;

  const pick = (c: Component) => {
    setPicked(c);
    setQuery(c.part_code);
    setOpen(false);
    field('count').focus();
    field('count').select();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      const n = Math.min(found.length, SHOWN);
      if (n) setActive((i) => (e.key === 'ArrowDown' ? (i + 1) % n : (i <= 0 ? n : i) - 1));
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === 'Enter' && !picked) {
      // The first Enter takes the part, the next one (in the count field) adds the line.
      e.preventDefault();
      const exact = found.length === 1 || fold(found[0]?.part_code) === fold(query.trim()) ? found[0] : undefined;
      const choice = shown[active] ?? exact;
      if (choice) pick(choice);
      else if (found.length) { setOpen(true); setActive(0); }
    }
  };
  const add = async (e: Event) => {
    e.preventDefault();
    if (!picked || busy) return;
    const n = parseUserQuantity(qty, locale.value);
    if (n === null || n < 1) {
      toast(t('projects.countInvalid'), { tone: 'warn' });
      return;
    }
    setBusy(true);
    try {
      await api.upsertBomLine({ project_id: project.id, component_id: picked.id, required_qty: n, note: '', add_to_existing: true });
      setPicked(null);
      setQuery('');
      setQty('1');
      onAdded();
      field('part').focus();
    } catch (err) {
      toast(errorMessage(err), { tone: 'warn' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form class="add-line" ref={form} onSubmit={(e) => void add(e)}>
      <div class="add-line-search">
        <TextField label={t('projects.addPart')} name="part" value={picked ? picked.part_code : query} mono placeholder={t('projects.addPartPlaceholder')} autoComplete="off"
          onValue={(v) => { setPicked(null); setQuery(v); setOpen(true); setActive(-1); }} onKeyDown={onKeyDown} onBlur={() => setOpen(false)}
          role="combobox" aria-expanded={shown.length > 0} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined} />
        {shown.length ? (
          // Pressing the mouse must not take the focus out of the field, which would close the list first.
          <div class="popover-list" onMouseDown={(e) => e.preventDefault()}>
            <ul role="listbox" id={listId} aria-label={t('projects.matches')}>
              {shown.map((c, i) => (
                <li key={c.id} id={`${listId}-${i}`} role="option" aria-selected={i === active} onClick={() => pick(c)}>
                  <Icon name={subcategoryIcon(categoryOf(c), c.subcategory)} size={16} />
                  <span class="mono">{c.part_code}</span>
                  <span class="muted truncate">{c.description}</span>
                  <span class="num muted">{formatNumber(c.quantity)}</span>
                </li>
              ))}
            </ul>
            {found.length > SHOWN ? <p class="muted">{t('projects.moreMatches', { count: found.length - SHOWN })}</p> : null}
          </div>
        ) : open && query.trim() && !picked ? (
          <div class="popover-list"><p class="muted" role="status">{t('projects.noMatch')}</p></div>
        ) : null}
      </div>
      <TextField label={project.boards > 1 ? t('projects.perBoard') : t('projects.required')} name="count" value={qty} onValue={setQty} inputMode="numeric" class="num" fieldClass="qty-field" autoComplete="off" />
      <Button type="submit" icon="plus" disabled={!picked || busy}>{t('projects.add')}</Button>
    </form>
  );
}

/** A stored count that can be typed over. A number that is not stored gives way to the stored one, and the owner hears why. */
export function CountInput({ value, label, max, refused, onSave }: { value: number; label: string; max?: number; refused: string; onSave: (n: number) => Promise<void> }) {
  const [text, setText] = useState(formatNumber(value));
  // Before the next key can arrive, so that a typed number is never taken back.
  useLayoutEffect(() => setText(formatNumber(value)), [value]);
  const putBack = (message: string) => {
    setText(formatNumber(value));
    toast(message, { tone: 'warn' });
  };
  const commit = async () => {
    const n = parseUserQuantity(text, locale.value);
    if (n === null || n < 1 || (max && n > max)) putBack(refused);
    else if (n === value) setText(formatNumber(value));
    else await onSave(n).catch((e) => putBack(errorMessage(e)));
  };
  return <input class="bg-input cell-input num" inputMode="numeric" aria-label={label} value={text} onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)} onChange={() => void commit()} />;
}

function NoteInput({ row, onSaved }: { row: BomRow; onSaved: (row: BomRow) => void }) {
  const [note, setNote] = useState(row.note);
  const stored = useRef(row.note);
  const save = useAutosave(row.id, async (text: string) => {
    const saved = await api.updateBomLine({ id: row.id, note: text });
    stored.current = saved.note;
    onSaved(saved);
  });
  // A note that changed elsewhere (an Undo, a schematic) is taken over; one that was typed here is not.
  useEffect(() => {
    if (row.note === stored.current) return;
    stored.current = row.note;
    setNote(row.note);
  }, [row.note]);
  return (
    <input class="bg-input cell-input" aria-label={t('projects.noteFor', { code: row.part_code })} placeholder={t('projects.note')} title={note} value={note} maxLength={1000}
      onInput={(e) => { const v = (e.currentTarget as HTMLInputElement).value; setNote(v); save.change(v); }} onBlur={() => void save.flush()} />
  );
}

export function BomTable({ boards, rows, onRow, onChange }: { boards: number; rows: BomRow[]; onRow: (row: BomRow) => void; onChange: () => void }) {
  const remove = async (row: BomRow) => {
    try {
      const link = await api.deleteBomLine(row.id);
      onChange();
      toastUndo(t('projects.lineRemoved', { code: row.part_code }), async () => {
        await api.upsertBomLine({ project_id: link.project_id, component_id: link.component_id, required_qty: link.required_qty, note: link.note, add_to_existing: true });
        onChange();
      });
    } catch (e) {
      toast(errorMessage(e), { tone: 'warn' });
    }
  };
  if (!rows.length) return <p class="muted bom-empty">{t('projects.bomEmpty')}</p>;
  return (
    <div class="bom-wrap">
      <table class="data-table bom-table">
        <thead>
          <tr>
            <th scope="col"><span class="bom-part"><span>{t('field.part_code')}</span><span>{t('projects.note')}</span></span></th>
            <th scope="col" class="is-end">{t('projects.stock')}</th>
            <th scope="col" class="is-end">{boards > 1 ? t('projects.perBoard') : t('projects.required')}</th>
            {boards > 1 ? <th scope="col" class="is-end bom-total">{t('projects.forBoards', { count: boards })}</th> : null}
            <th scope="col">{t('projects.status')}</th>
            <th scope="col"><span class="sr-only">{t('table.actions')}</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <div class="bom-part">
                  <div>
                    <button type="button" class="link-btn mono" onClick={() => { detailId.value = r.component_id; view.value = 'inventory'; }}>{r.part_code}</button>
                    {r.description ? <div class="muted">{r.description}</div> : null}
                  </div>
                  <NoteInput row={r} onSaved={onRow} />
                </div>
              </td>
              <td class="is-end num">{formatNumber(r.stock)}</td>
              <td class="is-end">
                <CountInput value={r.required_qty} label={t('projects.requiredFor', { code: r.part_code })} refused={t('projects.countInvalid')}
                  onSave={async (n) => { onRow(await api.updateBomLine({ id: r.id, required_qty: n })); onChange(); }} />
                {boards > 1 ? <div class="bom-total-below muted num">{t('projects.times', { boards: formatNumber(boards), total: formatNumber(r.needed) })}</div> : null}
              </td>
              {boards > 1 ? <td class="is-end num bom-total">{formatNumber(r.needed)}</td> : null}
              <td>{r.shortage > 0 ? <Badge tone="warn">{t('projects.missing', { count: r.shortage })}</Badge> : <Badge tone="ok">{t('projects.enough')}</Badge>}</td>
              <td class="is-end"><IconButton size="sm" icon="trash" label={t('projects.removeLine', { code: r.part_code })} onClick={() => void remove(r)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
