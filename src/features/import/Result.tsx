/**
 * What is left of an import once it is written: its result, the list of past imports, and the way back.
 */
import { signal } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../../api/commands';
import type { ImportBatch, UndoResult } from '../../api/types';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Badge, EmptyState, Note, Spinner } from '../../components/Misc';
import { formatDateTime, parseDbDate, t } from '../../i18n';
import { components } from '../../state/inventory';
import { view } from '../../state/ui';
import { errorMessage } from '../inventory/labels';
import { lastImport, lastUndo, someCodes, undoImport, type FinishedImport } from './apply';

/** The import whose undoing is being asked about. */
const asked = signal<{ id: number; label: string } | null>(null);

/** Codes named for one reason before the rest is counted. */
const CODES_NAMED = 40;
const REASONS = ['edited_since', 'used_in_project', 'stock_below', 'merged_since', 'deleted_since', 'code_taken', 'counted_since', 'imported_since'] as const;

/** What undoing an import does, or did: how many parts, and those that do not go back completely, with the reason. */
function undoText(result: UndoResult): string {
  const lines = (['deleted', 'reverted', 'restored'] as const).filter((k) => result[k]).map((k) => t(`import.undoCount.${k}`, { n: result[k] }));
  for (const reason of REASONS) {
    const codes = [...new Set(result.notes.filter((n) => n.reason === reason).map((n) => n.part_code))];
    if (codes.length) lines.push(t(`import.undoNote.${reason}`, { codes: someCodes(codes, CODES_NAMED) }));
  }
  return lines.join('\n');
}

const undoneText = (result: UndoResult) => (result.notes.length ? undoText(result) : t('import.doneUndoneBody'));

function LoadError({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div class="load-error">
      <Note tone="warn" icon="alert">{text}</Note>
      <Button size="sm" onClick={onRetry}>{t('common.retry')}</Button>
    </div>
  );
}

/** Says what undoing the import would do now, before it is done. (added) */
export function UndoDialog() {
  const what = asked.value;
  return what ? <UndoQuestion key={what.id} {...what} /> : null;
}

function UndoQuestion({ id, label }: { id: number; label: string }) {
  const [plan, setPlan] = useState<UndoResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => {
    setError(null);
    api.previewUndoImport(id).then(setPlan, (e: unknown) => setError(errorMessage(e)));
  };
  useEffect(load, []);
  const close = () => { asked.value = null; };
  const undo = async () => {
    setBusy(true);
    setError(null);
    try {
      await undoImport(id, label);
      close();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <Dialog title={t('import.undoTitle')} size="question" onClose={close} busy={busy} initialFocus="[data-cancel]"
      actions={
        <>
          <Button data-cancel onClick={close} disabled={busy}>{t('common.cancel')}</Button>
          <Button variant="danger" data-confirm onClick={() => void undo()} disabled={busy || !plan}>{t('import.undo')}</Button>
        </>
      }>
      <p><strong>{label}</strong></p>
      {plan ? (
        <>
          <p class="bg-dialog-text">{t('import.undoIntro')}</p>
          <p class="undo-text">{undoText(plan)}</p>
          {error ? <Note tone="warn" icon="alert">{error}</Note> : null}
        </>
      ) : error ? <LoadError text={error} onRetry={load} /> : <Spinner label={t('common.loading')} />}
    </Dialog>
  );
}

function doneText(d: FinishedImport): string {
  return [
    t('import.doneBody', { count: d.created, updated: d.updated, pieces: t('status.pieces', { count: d.pieces }) }),
    d.result.unchanged ? t('import.doneUnchanged', { count: d.result.unchanged }) : '',
    d.removed ? t('import.doneRemoved', { count: d.removed }) : '',
  ].filter(Boolean).join(' ');
}

const askUndo = (d: FinishedImport) => { asked.value = { id: d.result.batch_id, label: d.label }; };
const close = () => { lastImport.value = null; };

/** The import that was written last, on a page of its own. */
export function Done({ done }: { done: FinishedImport }) {
  const { undone } = done;
  return (
    <EmptyState icon={undone ? 'undo' : 'checkCircle'} title={undone ? t('import.doneUndoneTitle') : t('import.doneTitle')}
      actions={
        <>
          <Button variant="primary" icon="inventory" onClick={() => { close(); view.value = 'inventory'; }}>{t('import.showInventory')}</Button>
          {!undone ? <Button icon="undo" onClick={() => askUndo(done)}>{t('import.undo')}</Button> : null}
          <Button variant="quiet" onClick={close}>{t('import.another')}</Button>
        </>
      }>
      {undone ? undoneText(undone) : doneText(done)}
    </EmptyState>
  );
}

/** The same above the review of the next list, which opened by itself. (added) */
export function DoneStrip({ done }: { done: FinishedImport }) {
  const { undone, label } = done;
  return (
    <div class="done-strip" role="status">
      <div class="done-strip-text">
        <strong>{t(undone ? 'import.undoneOf' : 'import.finished', { source: label })}</strong>
        <span class="undo-text muted small">{undone ? undoneText(undone) : doneText(done)}</span>
      </div>
      {!undone ? <Button size="sm" variant="quiet" icon="undo" onClick={() => askUndo(done)}>{t('import.undo')}</Button> : null}
      <Button size="sm" variant="quiet" onClick={close}>{t('common.close')}</Button>
    </div>
  );
}

/** "Set counts" can lower a count, and the stored number of pieces leaves that out. */
function countsText(b: ImportBatch): string {
  const { created, updated } = b;
  return b.mode === 'sync' ? t('import.history.countsSet', { created, updated }) : t('import.history.counts', { created, updated, pieces: t('status.pieces', { count: b.pieces }) });
}

function PastImports() {
  const [list, setList] = useState<ImportBatch[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    api.listImports().then(setList, () => setFailed(true));
  };
  useEffect(load, [components.value]);
  if (failed) return <LoadError text={t('import.history.failed')} onRetry={load} />;
  if (!list) return <Spinner label={t('common.loading')} />;
  if (!list.length) return <p class="muted">{t('import.history.empty')}</p>;
  return (
    <table class="data-table">
      <thead>
        <tr>
          <th scope="col">{t('import.history.when')}</th>
          <th scope="col">{t('import.history.source')}</th>
          <th scope="col">{t('import.history.mode')}</th>
          <th scope="col" class="is-end">{t('import.history.result')}</th>
          <th scope="col"><span class="sr-only">{t('table.actions')}</span></th>
        </tr>
      </thead>
      <tbody>
        {list.map((b) => (
          <tr key={b.id} class={b.status === 'undone' ? 'is-excluded' : undefined}>
            <td>{formatDateTime(parseDbDate(b.created_at))}</td>
            <td class="truncate" title={b.source_label}>{b.source_label}</td>
            <td>{t(`import.mode.${b.mode}.title`)}</td>
            <td class="is-end num muted">{countsText(b)}</td>
            <td class="is-end">
              {b.status === 'undone' ? <Badge tone="muted">{t('import.history.undone')}</Badge> : (
                <Button size="sm" variant="quiet" icon="undo" onClick={() => { asked.value = { id: b.id, label: b.source_label }; }}>{t('import.undo')}</Button>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function History() {
  const undo = lastUndo.value;
  return (
    <section class="import-history">
      <h2 class="section-title">{t('import.history.title')}</h2>
      {undo ? (
        <div class="done-strip" role="status">
          <div class="done-strip-text">
            <strong>{t('import.undoneOf', { source: undo.label })}</strong>
            <span class="undo-text muted small">{undoneText(undo.result)}</span>
          </div>
          <Button size="sm" variant="quiet" onClick={() => { lastUndo.value = null; }}>{t('common.close')}</Button>
        </div>
      ) : null}
      <PastImports />
    </section>
  );
}
