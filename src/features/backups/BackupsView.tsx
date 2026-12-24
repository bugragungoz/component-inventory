/**
 * Backups: every copy the app made (automatic, before an import, before a restore ...), what
 * changed since each one, and restore. Restoring asks first and keeps a copy of the current data,
 * so a restore can itself be undone.
 */
import { useEffect, useState } from 'preact/hooks';
import { api } from '../../api/commands';
import type { BackupDiff, BackupEntry, FieldChange } from '../../api/types';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { IconButton } from '../../components/IconButton';
import { Badge, EmptyState, Note, Spinner, Tabs } from '../../components/Misc';
import { ATTRIBUTE_FIELDS } from '../../domain/attributes';
import { formatBytes, formatDateTime, formatNumber, formatValue, parseLocalDate, t } from '../../i18n';
import { confirm } from '../../state/dialogs';
import { customColumns, loadInventory } from '../../state/inventory';
import { settings } from '../../state/settings';
import { toast, toastWithUndo } from '../../state/toasts';
import { forgetUndo } from '../../state/undo';
import { attrLabel, categoryLabel, errorMessage, fieldLabel, isNumberParameter, subcategoryLabel, valueText } from '../inventory/labels';
import { lastBackup } from '../shell/StatusBar';

function show(v: unknown): string {
  if (typeof v === 'number') return formatValue(v);
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/**
 * The label of a changed field and how its values are written. Parameters come as "attributes.<key>",
 * columns of the owner as "custom_fields.<key>", lines of a project's parts list as "bom.<part code>".
 */
function described(field: string): { label: string; write: (v: unknown) => string } {
  const at = field.indexOf('.');
  const key = field.slice(at + 1);
  switch (at < 0 ? field : field.slice(0, at)) {
    case 'category': return { label: fieldLabel(field), write: (v) => categoryLabel(String(v)) };
    case 'subcategory': return { label: fieldLabel(field), write: (v) => subcategoryLabel(String(v)) };
    case 'image_path': return { label: fieldLabel(field), write: (v) => String(v).split(/[\\/]/).pop()! };
    case 'attributes': {
      const unit = ATTRIBUTE_FIELDS[key]?.unit;
      return { label: unit ? `${attrLabel(key)} (${unit})` : attrLabel(key), write: (v) => valueText(v, isNumberParameter(key)) };
    }
    case 'custom_fields': {
      const column = customColumns.value.find((c) => c.col_key === key);
      return { label: column?.col_label ?? key, write: (v) => valueText(v, column?.col_type === 'number') };
    }
    case 'bom': return { label: t('backups.bomLine', { code: key }), write: show };
    case 'boards': return { label: t('backups.boards'), write: show };
    case 'parts_list': return { label: t('projects.bom'), write: show };
    case 'schematic_path': return { label: t('projects.schematic'), write: show };
    default: return { label: fieldLabel(field), write: show };
  }
}

/** Field, then, now. A project's field may come as its name alone: then only the change is known. */
function ChangeCells({ change }: { change: string | FieldChange }) {
  const { field, before, after } = typeof change === 'string' ? { field: change, before: undefined, after: undefined } : change;
  const { label, write } = described(field);
  const text = (v: unknown) => (v === null || v === undefined || v === '' ? '-' : write(v));
  return (
    <>
      <td>{label}</td>
      {typeof change === 'string' ? <td class="muted" colSpan={2}>{t('backups.changed')}</td> : (
        <>
          <td class="muted"><del>{text(before)}</del></td>
          <td><ins>{text(after)}</ins></td>
        </>
      )}
    </>
  );
}

function DiffDialog({ entry, onClose }: { entry: BackupEntry; onClose: () => void }) {
  const [diff, setDiff] = useState<BackupDiff | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'changed' | 'added' | 'removed' | 'projects'>('changed');
  useEffect(() => { api.diffBackup(entry.file_name).then(setDiff, (e) => setError(errorMessage(e))); }, [entry.file_name]);
  const head = (first: string) => <thead><tr><th scope="col">{first}</th><th scope="col">{t('backups.field')}</th><th scope="col">{t('backups.then')}</th><th scope="col">{t('backups.now')}</th></tr></thead>;
  return (
    <Dialog title={t('backups.diffTitle', { time: formatDateTime(parseLocalDate(entry.created_at)) })} onClose={onClose} size="wide">
      {error ? <Note tone="warn" icon="alert">{error}</Note> : !diff ? <Spinner label={t('common.loading')} /> : (
        <>
          <p class="muted">{t('backups.diffBody')}</p>
          <Tabs value={tab} onChange={setTab} label={t('backups.diffTabs')} tabs={[
            { value: 'changed', label: t('backups.changed'), count: diff.changed.length },
            { value: 'added', label: t('backups.added'), count: diff.added.length },
            { value: 'removed', label: t('backups.removed'), count: diff.removed.length },
            { value: 'projects', label: t('nav.projects'), count: diff.projects.length },
          ]} />
          <div class="tab-panel diff-panel" role="tabpanel">
            {tab === 'changed' ? (
              diff.changed.length ? (
                <table class="data-table">
                  {head(fieldLabel('part_code'))}
                  <tbody>
                    {diff.changed.flatMap((c) => c.fields.map((f, i) => (
                      <tr key={`${c.part_code}-${f.field}`}>
                        <td class="mono">{i === 0 ? c.part_code : ''}</td>
                        <ChangeCells change={f} />
                      </tr>
                    )))}
                  </tbody>
                </table>
              ) : <p class="muted">{t('backups.noneChanged')}</p>
            ) : null}
            {tab === 'projects' ? (
              diff.projects.length ? (
                <table class="data-table">
                  {head(t('backups.project'))}
                  <tbody>
                    {diff.projects.flatMap((p) => (p.change === 'changed' ? (p.fields as Array<string | FieldChange>).map((f, i) => (
                      <tr key={`${p.name}-${i}`}>
                        <td>{i === 0 ? p.name : ''}</td>
                        <ChangeCells change={f} />
                      </tr>
                    )) : [<tr key={`${p.name}-${p.change}`}><td>{p.name}</td><td colSpan={3}><Badge>{t(`backups.${p.change}`)}</Badge></td></tr>]))}
                  </tbody>
                </table>
              ) : <p class="muted">{t('backups.noneProjects')}</p>
            ) : null}
            {tab === 'added' || tab === 'removed' ? (
              (tab === 'added' ? diff.added : diff.removed).length ? (
                <table class="data-table">
                  <thead><tr><th scope="col">{fieldLabel('part_code')}</th><th scope="col" class="is-end">{fieldLabel('quantity')}</th><th scope="col">{fieldLabel('description')}</th></tr></thead>
                  <tbody>
                    {(tab === 'added' ? diff.added : diff.removed).map((c) => (
                      <tr key={c.part_code}><td class="mono">{c.part_code}</td><td class="is-end num">{formatNumber(c.quantity)}</td><td class="muted truncate">{c.description}</td></tr>
                    ))}
                  </tbody>
                </table>
              ) : <p class="muted">{tab === 'added' ? t('backups.noneAdded') : t('backups.noneRemoved')}</p>
            ) : null}
          </div>
        </>
      )}
    </Dialog>
  );
}

/** Says that another inventory is in place now and offers Undo: back to the copy made right before. */
export function restoredFrom(safetyCopy: string, message: string, onDone?: () => void): void {
  forgetUndo();
  toastWithUndo(message, t('common.undo'), async () => {
    try {
      await api.restoreBackup(safetyCopy);
      forgetUndo();
      await loadInventory();
      onDone?.();
      toast(t('backups.restoreUndone'), { tone: 'ok' });
    } catch (e) {
      toast(errorMessage(e), { tone: 'warn' });
    }
  });
}

export async function restoreBackup(entry: BackupEntry, onDone?: () => void): Promise<void> {
  const ok = await confirm({
    title: t('backups.restoreTitle'),
    body: t('backups.restoreBody', { time: formatDateTime(parseLocalDate(entry.created_at)) }),
    confirmLabel: t('backups.restore'),
    cancelLabel: t('common.cancel'),
    danger: true,
  });
  if (!ok) return;
  try {
    const r = await api.restoreBackup(entry.file_name);
    await loadInventory();
    onDone?.();
    restoredFrom(r.safety_backup.file_name, t('backups.restored'), onDone);
  } catch (e) {
    toast(errorMessage(e), { tone: 'warn' });
  }
}

/** What the app does by itself, as the settings say now (0 minutes: never; 0 kept: all). */
function policy(): string {
  const minutes = settings.value?.backup_interval_minutes ?? 0;
  const kept = settings.value?.backup_retention ?? 0;
  return [
    minutes > 0 ? t('backups.policyEvery', { count: minutes }) : t('backups.policyOff'),
    kept > 0 ? t('backups.policyKeep', { count: kept }) : t('backups.policyKeepAll'),
    t('backups.policyNever'),
  ].join(' ');
}

export function BackupsView() {
  const [list, setList] = useState<BackupEntry[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [diffFor, setDiffFor] = useState<BackupEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const reload = () => api.listBackups().then((l) => { setList(l); setFailed(null); }, (e) => setFailed(errorMessage(e)));
  useEffect(() => { void reload(); }, [lastBackup.value?.file_name]);

  const create = async () => {
    setBusy(true);
    try {
      const b = await api.createBackup('manual');
      lastBackup.value = b;
      toast(t('backups.created'), { tone: 'ok' });
      await reload();
    } catch (e) {
      toast(errorMessage(e), { tone: 'warn' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="view backups-view">
      <header class="toolbar">
        <h1 class="view-title">{t('nav.backups')}</h1>
        <span class="grow" />
        <Button variant="quiet" icon="folder" onClick={() => void api.openFolder('backups').catch((e) => toast(errorMessage(e), { tone: 'warn' }))}>{t('backups.openFolder')}</Button>
        <Button variant="primary" icon="backup" onClick={() => void create()} disabled={busy}>{t('backups.create')}</Button>
      </header>
      <div class="view-body">
        <Note icon="info">{policy()} {t('backups.notInside')}</Note>
        {failed ? (
          <EmptyState icon="alert" title={t('backups.unreadableTitle')} actions={<Button variant="primary" onClick={() => void reload()}>{t('common.retry')}</Button>}>{failed}</EmptyState>
        ) : !list ? <Spinner label={t('common.loading')} /> : list.length === 0 ? (
          <EmptyState icon="backup" title={t('backups.emptyTitle')} actions={<Button variant="primary" onClick={() => void create()}>{t('backups.create')}</Button>}>{t('backups.emptyBody')}</EmptyState>
        ) : (
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">{t('backups.when')}</th>
                <th scope="col">{t('backups.kind')}</th>
                <th scope="col" class="is-end">{t('backups.size')}</th>
                <th scope="col"><span class="sr-only">{t('table.actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {list.map((b) => (
                <tr key={b.file_name}>
                  <td><span title={b.file_name}>{formatDateTime(parseLocalDate(b.created_at))}</span></td>
                  <td><Badge tone={b.kind === 'manual' ? 'accent' : b.kind === 'auto' ? 'muted' : 'info'}>{t(`backups.kinds.${b.kind}`)}</Badge></td>
                  <td class="is-end num muted">{formatBytes(b.size_bytes)}</td>
                  <td class="is-end row-actions">
                    <Button size="sm" variant="quiet" icon="diff" onClick={() => setDiffFor(b)}>{t('backups.compare')}</Button>
                    <Button size="sm" icon="history" onClick={() => void restoreBackup(b, () => void reload())}>{t('backups.restore')}</Button>
                    <IconButton size="sm" icon="copy" label={t('backups.copyName', { name: b.file_name })} onClick={() => void navigator.clipboard?.writeText(b.path).then(() => toast(t('backups.copied'), { tone: 'ok' }), () => {})} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {diffFor ? <DiffDialog entry={diffFor} onClose={() => setDiffFor(null)} /> : null}
    </div>
  );
}
