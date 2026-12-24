/**
 * Settings, saved in the database as they change. Folders are chosen with the system dialog only.
 * Languages show whether a native speaker has reviewed them.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { api } from '../../api/commands';
import type { AppInfo, AppSettings } from '../../api/types';
import { Button } from '../../components/Button';
import { Select, TextField } from '../../components/Field';
import { IconButton } from '../../components/IconButton';
import { Badge, Note } from '../../components/Misc';
import { Switch } from '../../components/Switch';
import { parseUserQuantity } from '../../domain/number';
import { formatDateTime, formatNumber, LOCALES, locale, parseDbDate, PSEUDO_LOCALE, t } from '../../i18n';
import { confirm } from '../../state/dialogs';
import { components, customColumns, loadInventory } from '../../state/inventory';
import { saveSettings, settings } from '../../state/settings';
import { toast } from '../../state/toasts';
import { settingsTarget } from '../../state/ui';
import { restoredFrom } from '../backups/BackupsView';
import { bulkDone } from '../inventory/actions';
import { errorMessage } from '../inventory/labels';
import { appVersion, syncStatus } from '../shell/StatusBar';
import { checkForUpdate, readAppVersion } from '../shell/update';

function Section({ id, title, children, hint }: { id: string; title: string; children: ComponentChildren; hint?: string }) {
  return (
    <section class="settings-section" aria-labelledby={`settings-${id}`}>
      <div class="settings-side">
        <h2 id={`settings-${id}`}>{title}</h2>
        {hint ? <p class="muted">{hint}</p> : null}
      </div>
      <div class="settings-main">{children}</div>
    </section>
  );
}

/** A whole-number setting saved on blur or Enter, with the range the Rust side enforces. */
function NumberSetting({ label, value, min, max, onSave, hint }: { label: string; value: number; min: number; max: number; onSave: (n: number) => void; hint?: string }) {
  const [text, setText] = useState(String(value));
  const [error, setError] = useState<string | null>(null);
  // Before the next key: an effect after drawing would put the old text over what is typed by then.
  useLayoutEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = parseUserQuantity(text, locale.value);
    if (n === null || n < min || n > max) {
      setError(t('settings.range', { min, max }));
      return;
    }
    setError(null);
    setText(String(n));
    if (n !== value) onSave(n);
  };
  return (
    <TextField label={label} value={text} onValue={setText} inputMode="numeric" class="num" error={error} hint={hint}
      onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} fieldClass="field-narrow" />
  );
}

export function SettingsView() {
  const s = settings.value;
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [baseName, setBaseName] = useState(s?.drive_base_name ?? '');
  const [baseError, setBaseError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [extension, setExtension] = useState<string | null>(null);
  useEffect(() => {
    api.appInfo().then(setInfo, () => {});
    api.extensionFolder().then(setExtension, () => {});
    void readAppVersion().then((v) => { if (v) appVersion.value = v; });
  }, []);
  const shown = !!s;
  useLayoutEffect(() => {
    if (!shown || !settingsTarget.value) return;
    document.getElementById(`settings-${settingsTarget.value}`)?.scrollIntoView();
    settingsTarget.value = null;
  }, [shown]);
  useLayoutEffect(() => setBaseName(s?.drive_base_name ?? ''), [s?.drive_base_name]);
  if (!s) return null;

  const save = (patch: Partial<AppSettings>) => void saveSettings(patch).catch((e) => toast(errorMessage(e), { tone: 'warn' }));
  const pick = async (kind: 'export' | 'drive') => {
    try {
      const next = await api.pickFolder(kind);
      if (!next) return;
      settings.value = next;
      if (kind === 'drive') await syncNow();
    } catch (e) {
      toast(errorMessage(e), { tone: 'warn' });
    }
  };
  const whileSyncing = async (work: () => Promise<unknown>) => {
    setSyncing(true);
    try {
      await work();
    } catch (e) {
      toast(errorMessage(e), { tone: 'warn' });
    } finally {
      setSyncing(false);
    }
  };
  const syncNow = () => whileSyncing(async () => { syncStatus.value = await api.syncNow(); });
  // The copy follows the switch, the folder and the file name at once, not with the next change of a part.
  const saveDrive = (patch: Partial<AppSettings>) => whileSyncing(async () => {
    await saveSettings(patch);
    syncStatus.value = await api.syncNow();
  });
  const saveBaseName = async (e: Event) => {
    const name = (e.currentTarget as HTMLInputElement).value.trim();
    if (!name) {
      setBaseError(t('settings.drive.errBaseName', { name: s.drive_base_name }));
      return;
    }
    if (name !== s.drive_base_name) await saveDrive({ drive_base_name: name });
    // The core replaces characters that a file name cannot have.
    setBaseName(settings.value?.drive_base_name ?? '');
  };
  const loadDriveCopy = async () => {
    const ok = await confirm({
      title: t('settings.drive.loadTitle'), body: t('settings.drive.loadBody', { count: components.value.length }),
      confirmLabel: t('settings.drive.load'), cancelLabel: t('common.cancel'),
    });
    if (!ok) return;
    await whileSyncing(async () => {
      const { safety_backup } = await api.loadDriveCopy();
      await loadInventory();
      syncStatus.value = await api.syncNow();
      restoredFrom(safety_backup.file_name, t('settings.drive.loaded', { count: components.value.length }));
    });
  };
  const replaceDriveCopy = async () => {
    const ok = await confirm({
      title: t('settings.drive.replaceTitle'), body: t('settings.drive.replaceBody'),
      confirmLabel: t('settings.drive.replace'), cancelLabel: t('common.cancel'),
    });
    if (ok) await whileSyncing(async () => { syncStatus.value = await api.replaceDriveCopy(); });
  };
  const removeColumn = async (id: number, label: string) => {
    const ok = await confirm({ title: t('settings.columns.deleteTitle', { name: label }), body: t('settings.columns.deleteBody'), confirmLabel: t('settings.columns.delete'), cancelLabel: t('common.cancel'), danger: true });
    if (!ok) return;
    try {
      const done = await api.deleteCustomColumn(id);
      await loadInventory();
      bulkDone(t('settings.columns.deleted', { name: label }), done);
    } catch (e) {
      toast(errorMessage(e), { tone: 'warn' });
    }
  };
  const sync = syncStatus.value;
  const current = s.language ?? locale.value;
  const langInfo = LOCALES.find((l) => l.code === current);

  return (
    <div class="view settings-view">
      <header class="toolbar">
        <h1 class="view-title">{t('nav.settings')}</h1>
      </header>
      <div class="view-body settings-body">
        <Section id="language" title={t('settings.language.title')}>
          <Select label={t('settings.language.label')} value={current} onValue={(v) => save({ language: v })}
            options={[
              ...LOCALES.map((l) => ({ value: l.code, label: l.reviewed ? l.nativeName : `${l.nativeName} (${t('settings.language.unreviewed')})` })),
              ...(import.meta.env.DEV ? [{ value: PSEUDO_LOCALE, label: 'Pseudo (en-XA)' }] : []),
            ]} />
          {langInfo && !langInfo.reviewed ? <Note icon="globe">{t('settings.language.unreviewedNote')}</Note> : null}
          <Select label={t('settings.theme.label')} value={s.theme} onValue={(v) => save({ theme: v as AppSettings['theme'] })}
            options={[{ value: 'system', label: t('settings.theme.system') }, { value: 'dark', label: t('settings.theme.dark') }, { value: 'light', label: t('settings.theme.light') }]} />
        </Section>

        <Section id="parts" title={t('settings.parts.title')}>
          <NumberSetting label={t('settings.parts.defaultQuantity')} value={s.default_quantity} min={0} max={999_999} onSave={(n) => save({ default_quantity: n })} />
          <NumberSetting label={t('settings.parts.lowStock')} value={s.low_stock_threshold} min={0} max={999_999} onSave={(n) => save({ low_stock_threshold: n })} hint={t('settings.parts.lowStockHint')} />
          <Select label={t('settings.parts.formMode')} value={s.form_mode} onValue={(v) => save({ form_mode: v as AppSettings['form_mode'] })}
            options={[{ value: 'simple', label: t('edit.simple') }, { value: 'detailed', label: t('edit.detailed') }]} />
          <Select label={t('settings.parts.storagePlace')} value={s.show_storage_place} onValue={(v) => save({ show_storage_place: v as AppSettings['show_storage_place'] })}
            hint={t('settings.parts.storagePlaceHint')}
            options={[{ value: 'auto', label: t('settings.parts.placeAuto') }, { value: 'show', label: t('settings.parts.placeShow') }, { value: 'hide', label: t('settings.parts.placeHide') }]} />
        </Section>

        <Section id="backups" title={t('settings.backups.title')} hint={t('settings.backups.hint')}>
          <NumberSetting label={t('settings.backups.interval')} value={s.backup_interval_minutes} min={0} max={1440} onSave={(n) => save({ backup_interval_minutes: n })} hint={t('settings.backups.intervalHint')} />
          <NumberSetting label={t('settings.backups.retention')} value={s.backup_retention} min={1} max={500} onSave={(n) => save({ backup_retention: n })} hint={t('settings.backups.retentionHint')} />
          <div class="inline-actions">
            <Button icon="folder" onClick={() => void api.openFolder('data').catch((e) => toast(errorMessage(e), { tone: 'warn' }))}>{t('settings.backups.openData')}</Button>
          </div>
        </Section>

        <Section id="export" title={t('settings.export.title')}>
          <div class="folder-row">
            <span class={s.export_folder ? 'mono truncate' : 'muted'}>{s.export_folder ?? t('settings.export.none')}</span>
            <Button size="sm" icon="folder" onClick={() => void pick('export')}>{t('settings.choose')}</Button>
            {s.export_folder ? <Button size="sm" variant="quiet" onClick={() => save({ export_folder: null })}>{t('settings.clear')}</Button> : null}
          </div>
        </Section>

        <Section id="drive" title={t('settings.drive.title')} hint={t('settings.drive.hint')}>
          <Switch label={t('settings.drive.enable')} checked={s.drive_enabled} onChange={(on) => void saveDrive({ drive_enabled: on })} disabled={!s.drive_folder && !s.drive_enabled}
            hint={!s.drive_folder ? t('settings.drive.needFolder') : undefined} />
          <div class="folder-row">
            <span class={s.drive_folder ? 'mono truncate' : 'muted'}>{s.drive_folder ?? t('settings.drive.noFolder')}</span>
            <Button size="sm" icon="folder" onClick={() => void pick('drive')}>{t('settings.choose')}</Button>
            {s.drive_folder ? <Button size="sm" variant="quiet" onClick={() => void saveDrive({ drive_folder: null, drive_enabled: false })}>{t('settings.clear')}</Button> : null}
          </div>
          <TextField label={t('settings.drive.baseName')} value={baseName} onValue={(v) => { setBaseName(v); setBaseError(null); }} error={baseError} mono fieldClass="field-narrow"
            hint={t('settings.drive.baseNameHint', { name: baseName.trim() || s.drive_base_name })}
            onBlur={(e) => void saveBaseName(e)} onKeyDown={(e) => { if (e.key === 'Enter') void saveBaseName(e); }} />
          {sync?.state === 'other' && sync.other ? (
            <Note icon="alert" tone="warn">
              {sync.other.parts === null
                ? t('settings.drive.otherUnreadable', { name: `${s.drive_base_name}.db` })
                : t('settings.drive.other', { count: sync.other.parts, time: formatDateTime(parseDbDate(sync.other.written_at)) })}
              <span class="note-actions">
                {sync.other.parts !== null ? <Button size="sm" onClick={() => void loadDriveCopy()} disabled={syncing}>{t('settings.drive.load')}</Button> : null}
                <Button size="sm" onClick={() => void replaceDriveCopy()} disabled={syncing}>{t('settings.drive.replace')}</Button>
              </span>
            </Note>
          ) : null}
          <div class="folder-row">
            <span class={sync?.state === 'error' || sync?.state === 'other' ? 'tone-warn' : 'muted'}>
              {!sync || sync.state === 'off' ? t('status.syncOff') : sync.state === 'error' ? t('status.syncError', { error: sync.last_error ?? '' })
                : sync.state === 'other' ? t('status.syncOther') : sync.state === 'pending' ? t('status.syncPending') : t('settings.drive.lastSync', { time: formatDateTime(parseDbDate(sync.last_sync_at)) })}
            </span>
            <Button size="sm" icon="refresh" onClick={() => void syncNow()} disabled={!s.drive_enabled || syncing}>{t('settings.drive.syncNow')}</Button>
          </div>
          {sync?.files.length ? <p class="muted mono small">{sync.files.join(', ')}</p> : null}
        </Section>

        <Section id="extension" title={t('settings.extension.title')} hint={t('settings.extension.hint')}>
          <Switch label={t('settings.extension.links')} checked={s.browser_links} onChange={(on) => save({ browser_links: on })} hint={t('settings.extension.linksHint')} />
          {extension ? (
            <>
              <h3 class="settings-sub">{t('settings.extension.setup')}</h3>
              <ol class="steps">
                <li>{t('settings.extension.step1')}</li>
                <li>{t('settings.extension.step2')}</li>
                <li>{t('settings.extension.step3')}</li>
              </ol>
              <div class="folder-row">
                <span class="mono truncate" title={extension}>{extension}</span>
                <Button size="sm" icon="copy" onClick={() => void navigator.clipboard?.writeText(extension).then(() => toast(t('settings.extension.copied'), { tone: 'ok' }), () => {})}>{t('settings.extension.copy')}</Button>
                <Button size="sm" variant="quiet" icon="folder" onClick={() => void api.openFolder('extension').catch((e) => toast(errorMessage(e), { tone: 'warn' }))}>{t('settings.extension.open')}</Button>
              </div>
              <p class="muted">{t('settings.extension.update')}</p>
            </>
          ) : <p class="muted">{t('settings.extension.missing')}</p>}
        </Section>
        <Section id="columns" title={t('settings.columns.title')} hint={t('settings.columns.hint')}>
          {customColumns.value.length ? (
            <ul class="plain-list">
              {customColumns.value.map((c) => (
                <li key={c.id}>
                  <span>{c.col_label}</span>
                  <span class="muted mono small">{c.col_key}</span>
                  <span class="grow" />
                  <IconButton size="sm" icon="trash" label={t('settings.columns.deleteTitle', { name: c.col_label })} onClick={() => void removeColumn(c.id, c.col_label)} />
                </li>
              ))}
            </ul>
          ) : <p class="muted">{t('settings.columns.none')}</p>}
        </Section>

        <Section id="updates" title={t('settings.updates.title')}>
          <Switch label={t('settings.updates.auto')} checked={s.update_check} onChange={(on) => save({ update_check: on })} hint={t('settings.updates.hint')} />
          <div class="inline-actions">
            <Button icon="refresh" onClick={() => void checkForUpdate(true)}>{t('settings.updates.now')}</Button>
          </div>
        </Section>

        <Section id="about" title={t('settings.about.title')}>
          <dl class="kv-list">
            <div class="kv"><dt>{t('settings.about.version')}</dt><dd class="mono">{appVersion.value || '-'}</dd></div>
            <div class="kv"><dt>{t('settings.about.data')}</dt><dd class="mono truncate" title={info?.data_dir}>{info?.data_dir ?? '-'}</dd></div>
            <div class="kv"><dt>{t('settings.about.schema')}</dt><dd class="num">{info ? formatNumber(info.schema_version) : '-'}</dd></div>
            <div class="kv"><dt>{t('settings.about.library')}</dt><dd>{info?.library_available ? <Badge tone="ok">{t('settings.about.libraryOn')}</Badge> : <Badge>{t('settings.about.libraryOff')}</Badge>}</dd></div>
            <div class="kv"><dt>{t('settings.about.languages')}</dt><dd>{LOCALES.map((l) => `${l.nativeName}${l.reviewed ? '' : ` (${t('settings.language.unreviewed')})`}`).join(', ')}</dd></div>
          </dl>
          <div class="inline-actions">
            <Button variant="quiet" icon="github" onClick={() => void api.openUrl('https://github.com/bugragungoz/component-inventory').catch(() => {})}>{t('about.github')}</Button>
            <Button variant="quiet" icon="external" onClick={() => void api.openUrl('https://github.com/bugragungoz/component-inventory/blob/master/CONTRIBUTING.md#translations').catch(() => {})}>{t('settings.about.translate')}</Button>
          </div>
        </Section>
      </div>
    </div>
  );
}
