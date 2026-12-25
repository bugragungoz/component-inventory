/** Rename a category or subcategory, choose table columns, list the keyboard shortcuts. */
import type { Signal } from '@preact/signals';
import { useState } from 'preact/hooks';
import { api } from '../../api/commands';
import type { Component, ColumnPref } from '../../api/types';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { TextField } from '../../components/Field';
import { IconButton } from '../../components/IconButton';
import { Kbd, Note } from '../../components/Misc';
import { Checkbox } from '../../components/Switch';
import { t } from '../../i18n';
import { categoryTree, components as allComponents, customColumns, filterCategory, filterLocation, filterSubcategory, loadInventory, selectedElsewhere, showStoragePlace, storagePlaces } from '../../state/inventory';
import { saveSettings, settings } from '../../state/settings';
import { toast } from '../../state/toasts';
import { columnsOpen, placeTarget, renameTarget, shortcutsOpen } from '../../state/ui';
import { bulkDone } from './actions';
import { BASE_COLUMNS, customColumnDefs } from './columns';
import { categoryLabel, codesOf, errorMessage, storedCategory, storedSubcategory, subcategoryLabel } from './labels';

/** A list that is filtered by a name goes along with its new name, and back again with the Undo. */
function follow(filter: Signal<string | null>, from: string, to: string): (() => void) | undefined {
  if (filter.value !== from) return undefined;
  filter.value = to;
  return () => { if (filter.value === to) filter.value = from; };
}

export function RenameDialog({ target }: { target: { category: string; subcategory: string | null } }) {
  const isSub = target.subcategory !== null;
  const from = target.subcategory ?? target.category;
  const label = isSub ? subcategoryLabel : categoryLabel;
  const [name, setName] = useState(label(from));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const names: Array<{ name: string; count: number }> = isSub ? categoryTree.value.find((n) => n.name === target.category)?.subs ?? [] : categoryTree.value;
  const count = names.find((n) => n.name === from)?.count ?? 0;
  // The label of the name itself is no new name, whatever else it could stand for.
  const to = !name.trim() || name.trim() === label(from) ? from : isSub ? storedSubcategory(name, target.category) : storedCategory(name);
  const joins = to !== from && names.some((n) => n.name === to);
  const close = () => { renameTarget.value = null; };
  const submit = async (e: Event) => {
    e.preventDefault();
    if (!name.trim()) {
      setError(t('rename.errEmpty'));
      return;
    }
    if (to === from) {
      close();
      return;
    }
    setBusy(true);
    try {
      const r = await api.renameCategory(from, to, isSub ? target.category : null);
      await loadInventory();
      const goBack = !isSub ? follow(filterCategory, from, to) : filterCategory.value === target.category ? follow(filterSubcategory, from, to) : undefined;
      close();
      bulkDone(t('rename.done', { count: r.count, name: label(to) }), r, goBack);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={t(isSub ? 'rename.subTitle' : 'rename.title', { name: label(from) })}
      onClose={close}
      busy={busy}
      size="question"
      actions={
        <>
          <Button onClick={close} disabled={busy}>{t('common.cancel')}</Button>
          <Button variant="primary" type="submit" form="rename-form" disabled={busy}>{t('rename.confirm')}</Button>
        </>
      }
    >
      <form id="rename-form" onSubmit={(e) => void submit(e)} class="stack">
        <TextField label={t('rename.newName')} value={name} onValue={(v) => { setName(v); setError(null); }} error={error} data-autofocus
          hint={t('rename.hint', { count })} />
        {joins ? <Note icon="merge" tone="info">{t('rename.mergeNote', { name: label(to) })}</Note> : null}
      </form>
    </Dialog>
  );
}

/**
 * Storage places mirror the owner's real boxes and drawers: put chosen parts in a place (a new name
 * creates it, an empty one takes them out), or rename a place for every part in it. One bulk patch
 * with a backup first, like the other bulk tools.
 */
export function PlaceDialog({ target }: { target: { kind: 'move'; parts: Component[] } | { kind: 'rename'; from: string } }) {
  const isRename = target.kind === 'rename';
  const from = isRename ? target.from : '';
  const parts = isRename ? partsIn(from) : target.parts;
  const hidden = isRename ? [] : selectedElsewhere.value;
  const [name, setName] = useState(from);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => { placeTarget.value = null; };
  const to = name.trim();
  const joins = isRename && to !== from && storagePlaces.value.some((p) => p.name === to);
  const submit = async (e: Event) => {
    e.preventDefault();
    if (isRename && !to) {
      setError(t('rename.errEmpty'));
      return;
    }
    if (isRename && to === from) {
      close();
      return;
    }
    setBusy(true);
    try {
      const r = await api.applyBulk({ patches: parts.map((c) => ({ id: c.id, location: to })), reason: 'storage place' });
      await loadInventory();
      const goBack = isRename ? follow(filterLocation, from, to) : undefined;
      close();
      bulkDone(to ? t('place.done', { count: r.count, name: to }) : t('place.cleared', { count: r.count }), r, goBack);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={isRename ? t('place.renameTitle', { name: from }) : t('place.moveTitle', { count: parts.length })}
      onClose={close}
      busy={busy}
      size="question"
      actions={
        <>
          <Button onClick={close} disabled={busy}>{t('common.cancel')}</Button>
          <Button variant="primary" type="submit" form="place-form" disabled={busy}>{isRename ? t('rename.confirm') : t('place.move')}</Button>
        </>
      }
    >
      <form id="place-form" onSubmit={(e) => void submit(e)} class="stack">
        <TextField label={isRename ? t('rename.newName') : t('field.location')} value={name} onValue={(v) => { setName(v); setError(null); }} error={error} data-autofocus
          list="place-options" autoComplete="off" hint={isRename ? t('rename.hint', { count: parts.length }) : t('place.moveHint')} />
        <datalist id="place-options">{storagePlaces.value.map((p) => <option value={p.name} key={p.name} />)}</datalist>
        {hidden.length ? <Note icon="info" tone="info">{t('selection.hiddenCodes', { count: hidden.length, codes: codesOf(hidden, 5) })}</Note> : null}
        {joins ? <Note icon="merge" tone="info">{t('place.joinNote', { name: to })}</Note> : null}
      </form>
    </Dialog>
  );
}

function partsIn(place: string): Component[] {
  return allComponents.value.filter((c) => c.location === place);
}

/** Marks a column in the list that Save has yet to make. New columns are not stored before, so that Cancel leaves none behind. */
const DRAFT = 'new:';

export function ColumnsDialog() {
  const all = [...BASE_COLUMNS, ...customColumnDefs(customColumns.value)].filter((c) => !c.fixed);
  const saved = settings.value?.table_columns ?? [];
  const initial: ColumnPref[] = [
    ...saved.filter((p) => all.some((c) => c.key === p.key)),
    ...all.filter((c) => !saved.some((p) => p.key === c.key)).map((c) => ({ key: c.key, visible: c.defaultVisible })),
  ];
  const [prefs, setPrefs] = useState<ColumnPref[]>(initial);
  const [newLabel, setNewLabel] = useState('');
  const [busy, setBusy] = useState(false);
  // The storage place shows and hides itself (Settings) until it is ticked here, so its tick follows the table.
  const [place, setPlace] = useState(showStoragePlace.value);
  const label = (key: string) => (key.startsWith(DRAFT) ? key.slice(DRAFT.length) : all.find((c) => c.key === key)?.label() ?? key);
  const shown = (p: ColumnPref) => p.visible && (p.key !== 'location' || place);
  const show = (key: string, on: boolean) => {
    const auto = key === 'location' && !showStoragePlace.value;
    if (auto) setPlace(on);
    if (!auto || on) setPrefs(prefs.map((x) => (x.key === key ? { ...x, visible: on } : x)));
  };
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= prefs.length) return;
    const next = prefs.slice();
    [next[i], next[j]] = [next[j]!, next[i]!];
    setPrefs(next);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-col-row="${j}"] [data-move="${d}"]`)?.focus());
  };
  const reset = () => {
    setPrefs([...all.map((c) => ({ key: c.key, visible: c.defaultVisible })), ...prefs.filter((p) => p.key.startsWith(DRAFT))]);
    setPlace(showStoragePlace.value);
  };
  const close = () => { columnsOpen.value = false; };
  /** The list with the name that is typed below it. */
  const withDraft = (): ColumnPref[] => {
    const key = DRAFT + newLabel.trim();
    return key === DRAFT || prefs.some((p) => p.key === key) ? prefs : [...prefs, { key, visible: true }];
  };
  const save = async () => {
    setBusy(true);
    try {
      let next = withDraft();
      setPrefs(next);
      setNewLabel('');
      for (const { key } of next.filter((p) => p.key.startsWith(DRAFT))) {
        const col = await api.saveCustomColumn({ id: null, col_label: label(key), col_type: 'text', is_visible: true, order_index: customColumns.value.length });
        // Kept step by step: another try after a failure does not make a column twice.
        customColumns.value = [...customColumns.value, col];
        next = next.map((p) => (p.key === key ? { key: col.col_key, visible: p.visible } : p));
        setPrefs(next);
      }
      await saveSettings({ table_columns: next, ...(place && !showStoragePlace.value ? { show_storage_place: 'show' as const } : {}) });
      close();
    } catch (e) {
      toast(errorMessage(e), { tone: 'warn' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={t('columns.title')}
      onClose={close}
      busy={busy}
      actions={
        <>
          <Button variant="quiet" onClick={reset}>{t('columns.reset')}</Button>
          <span class="grow" />
          <Button onClick={close}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={() => void save()} disabled={busy}>{t('common.save')}</Button>
        </>
      }
    >
      <p class="muted">{t('columns.body')}</p>
      <ul class="column-list">
        {prefs.map((p, i) => (
          <li key={p.key} data-col-row={i}>
            <Checkbox label={label(p.key)} checked={shown(p)} onChange={(on) => show(p.key, on)} />
            <span class="grow" />
            <IconButton size="sm" icon="chevronUp" label={t('columns.moveUp', { name: label(p.key) })} onClick={() => move(i, -1)} disabled={i === 0} data-move="-1" />
            <IconButton size="sm" icon="chevronDown" label={t('columns.moveDown', { name: label(p.key) })} onClick={() => move(i, 1)} disabled={i === prefs.length - 1} data-move="1" />
          </li>
        ))}
      </ul>
      <form class="inline-form" onSubmit={(e) => { e.preventDefault(); setPrefs(withDraft()); setNewLabel(''); }}>
        <TextField label={t('columns.newCustom')} value={newLabel} onValue={setNewLabel} hint={t('columns.newCustomHint')} />
        <Button type="submit" icon="plus" disabled={!newLabel.trim()}>{t('columns.add')}</Button>
      </form>
    </Dialog>
  );
}

/** The first nine are the ones that About lists. */
const SHORTCUTS: Array<[string[], string]> = [
  [['Ctrl', 'K'], 'commands.title'],
  [['Ctrl', ','], 'nav.settings'],
  [['Ctrl', 'F'], 'shortcuts.search'],
  [['Ctrl', 'N'], 'shortcuts.add'],
  [['Ctrl', 'I'], 'shortcuts.import'],
  [['Ctrl', 'E'], 'inventory.export'],
  [['Ctrl', 'Z'], 'shortcuts.undo'],
  [['F11'], 'window.fullscreen'],
  [['F1'], 'shortcuts.help'],
  [['Ctrl', '+'], 'window.larger'],
  [['Ctrl', '-'], 'window.smaller'],
  [['Ctrl', '0'], 'window.usual'],
  [['↑', '↓'], 'shortcuts.move'],
  [['Enter'], 'shortcuts.open'],
  [['Space'], 'shortcuts.select'],
  [['Delete'], 'shortcuts.delete'],
  [['Esc'], 'shortcuts.close'],
];

export function ShortcutList({ most = false }: { most?: boolean }) {
  return (
    <dl class="shortcut-list">
      {(most ? SHORTCUTS.slice(0, 9) : SHORTCUTS).map(([keys, label]) => (
        <div class="kv" key={keys.join('+')}>
          <dt>{keys.map((k, i) => <span key={k}>{i ? ' ' : ''}<Kbd>{k}</Kbd></span>)}</dt>
          <dd>{t(label)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ShortcutsDialog() {
  return (
    <Dialog title={t('shortcuts.title')} onClose={() => { shortcutsOpen.value = false; }} size="question">
      <ShortcutList />
    </Dialog>
  );
}
