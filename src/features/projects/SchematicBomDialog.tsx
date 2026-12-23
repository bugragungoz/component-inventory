/**
 * The parts a KiCad schematic asks for, next to what the project's list says now. Nothing is left
 * out without a word: parts that are not in stock, symbols KiCad does not count, and sheets whose
 * files are not there each have their own line. What the owner typed stays unless they choose to
 * take the counts of the schematic, a note always stays, and one Undo puts the old list back.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api } from '../../api/commands';
import type { BomRow, Project } from '../../api/types';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Select } from '../../components/Field';
import { Note, Spinner } from '../../components/Misc';
import { Checkbox } from '../../components/Switch';
import { bomFromSchematic, referenceList } from '../../domain/kicad';
import { formatNumber, t } from '../../i18n';
import { components } from '../../state/inventory';
import { errorMessage } from '../inventory/labels';
import { toastUndo } from './state';

export function SchematicBomDialog({ project, text, onClose, onDone }: { project: Project; text: string; onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<BomRow[] | null>(null);
  const [sheets, setSheets] = useState<Map<string, string>>(new Map());
  const [existing, setExisting] = useState<'keep' | 'replace'>('keep');
  const [skipped, setSkipped] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const files = useRef<HTMLInputElement>(null);

  const load = () => {
    setError(null);
    api.listBom(project.id).then(setRows, (e) => setError(errorMessage(e)));
  };
  useEffect(load, [project.id]);

  const found = useMemo(() => bomFromSchematic(text, components.value, sheets)!, [text, sheets]);
  const lines = found.matches.map((m) => {
    const row = rows?.find((r) => r.component_id === m.component_id);
    // A line that is there changes only when the owner says so.
    const open = !row || (existing === 'replace' && (row.required_qty !== m.qty || !row.note));
    return { ...m, row, open, write: open && !skipped.has(m.component_id) };
  });
  const added = lines.filter((l) => l.write && !l.row);
  const changed = lines.filter((l) => l.write && l.row);
  const differs = lines.some((l) => l.row && l.row.required_qty !== l.qty);

  const readSheets = async (list: FileList | null) => {
    const next = new Map(sheets);
    for (const f of list ?? []) next.set(f.name, await f.text());
    setSheets(next);
  };
  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.addBomLines([...added, ...changed].map((l) => ({
        project_id: project.id, component_id: l.component_id, required_qty: l.qty, note: l.row?.note ? '' : referenceList(l.refs, 1000), add_to_existing: false,
      })));
      toastUndo([added.length && t('projects.schematicAdded', { count: added.length }), changed.length && t('projects.schematicChanged', { count: changed.length })].filter(Boolean).join(' '), async () => {
        for (const { row } of changed) await api.updateBomLine({ id: row!.id, required_qty: row!.required_qty, note: row!.note });
        for (const r of await api.listBom(project.id)) if (added.some((l) => l.component_id === r.component_id)) await api.deleteBomLine(r.id);
        onDone();
      });
      onDone();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const label = !changed.length ? (added.length ? t('projects.schematicApply', { count: added.length }) : '')
    : added.length ? t('projects.schematicApplyBoth', { count: added.length, changed: formatNumber(changed.length) }) : t('projects.schematicChange', { count: changed.length });
  const names = (list: string[]) => [...new Set(list)].map((r) => { const n = list.filter((x) => x === r).length; return n > 1 ? `${r} x ${formatNumber(n)}` : r; }).join(', ');
  return (
    <Dialog title={t('projects.schematicTitle')} onClose={onClose} busy={busy} size="wide"
      actions={<><Button onClick={onClose} disabled={busy}>{t('common.cancel')}</Button><Button variant="primary" onClick={() => void apply()} disabled={busy || !rows || !label}>{label || t('projects.schematicNothing')}</Button></>}>
      <div class="stack">
        <p class="muted">{t('projects.schematicBody', { symbols: t('projects.symbols', { count: found.symbols }), pieces: t('status.pieces', { count: found.parts }) })}</p>
        {error ? (
          <Note tone="warn" icon="alert">
            {error}
            {rows ? null : <span class="note-actions"><Button size="sm" onClick={load}>{t('common.retry')}</Button></span>}
          </Note>
        ) : null}
        {found.missingSheets.length ? (
          <Note tone="warn" icon="schematic" title={t('projects.missingSheets', { count: found.missingSheets.length })}>
            {found.missingSheets.map((s) => `${s.name} (${s.file})`).join(', ')}
            <span class="note-actions">
              <Button size="sm" icon="folder" onClick={() => files.current!.click()}>{t('projects.addSheets')}</Button>
            </span>
          </Note>
        ) : null}
        <input ref={files} type="file" accept=".kicad_sch" multiple hidden aria-label={t('projects.addSheets')}
          onChange={(e) => { const input = e.currentTarget as HTMLInputElement; void readSheets(input.files).then(() => { input.value = ''; }); }} />
        {!rows ? (error ? null : <Spinner label={t('common.loading')} />) : lines.length ? (
          <>
            {differs ? (
              <Select label={t('projects.existing')} value={existing} onValue={(v) => setExisting(v as 'keep' | 'replace')} fieldClass="schematic-existing"
                options={[{ value: 'keep', label: t('projects.existingKeep') }, { value: 'replace', label: t('projects.existingReplace') }]} />
            ) : null}
            <table class="data-table">
              <thead>
                <tr>
                  <th scope="col"><span class="sr-only">{t('projects.take')}</span></th>
                  <th scope="col">{t('field.part_code')}</th>
                  <th scope="col" class="is-end">{t('projects.onSchematic')}</th>
                  <th scope="col" class="is-end">{t('projects.listNow')}</th>
                  <th scope="col" class="is-end">{t('projects.listAfter')}</th>
                  <th scope="col">{t('projects.refs')}</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => {
                  const after = l.write ? l.qty : l.row?.required_qty;
                  return (
                    <tr key={l.component_id}>
                      <td>{l.open ? <Checkbox label={l.part_code} hideLabel checked={l.write} onChange={(on) => setSkipped((s) => { const n = new Set(s); if (on) n.delete(l.component_id); else n.add(l.component_id); return n; })} /> : null}</td>
                      <td class="mono">{l.part_code}</td>
                      <td class="is-end num">{formatNumber(l.qty)}</td>
                      <td class="is-end num muted">{l.row ? formatNumber(l.row.required_qty) : '-'}</td>
                      <td class="is-end num">{after === undefined ? '-' : after === l.row?.required_qty ? formatNumber(after) : <strong>{formatNumber(after)}</strong>}</td>
                      <td class="muted mono refs">{referenceList(l.refs)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        ) : null}
        {found.unmatched.length ? (
          <section>
            <h3 class="section-title">{t('projects.unmatched', { count: found.unmatched.reduce((a, u) => a + u.qty, 0) })}</h3>
            <ul class="schematic-rest">
              {found.unmatched.map((u) => <li key={u.refs.join()}><span class="mono">{u.value || '?'}</span> <span class="num">x {formatNumber(u.qty)}</span> <span class="muted mono">{referenceList(u.refs)}</span></li>)}
            </ul>
          </section>
        ) : null}
        {found.excluded.length ? (
          <section>
            <h3 class="section-title">{t('projects.excluded', { count: found.excluded.length })}</h3>
            <p class="muted">{t('projects.excludedWhy')} <span class="mono">{referenceList(found.excluded)}</span></p>
          </section>
        ) : null}
        {found.unnumbered.length ? <p class="muted">{t('projects.unnumbered', { count: found.unnumbered.length })} <span class="mono">{names(found.unnumbered)}</span></p> : null}
        {found.doubled.length ? <p class="muted">{t('projects.doubled', { count: found.doubled.length })} <span class="mono">{referenceList(found.doubled)}</span></p> : null}
      </div>
    </Dialog>
  );
}
