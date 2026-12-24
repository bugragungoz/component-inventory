/**
 * The settings, a window over the page (docs/design/desktop-ui/settings-and-about.md): sections on one side,
 * the open one beside it, saved in the database as they change. Folders are chosen with the system dialog
 * only. Languages show whether a native speaker has reviewed them.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { api } from '../../api/commands';
import type { AppSettings } from '../../api/types';
import { Button } from '../../components/Button';
import { Select, TextField } from '../../components/Field';
import { IconButton } from '../../components/IconButton';
import { Icon } from '../../components/Icon';
import { Note } from '../../components/Misc';
import { Switch } from '../../components/Switch';
import { useModal } from '../../components/useModal';
import { parseUserQuantity } from '../../domain/number';
import { formatDateTime, formatNumber, LOCALES, locale, parseDbDate, PSEUDO_LOCALE, t } from '../../i18n';
import { confirm } from '../../state/dialogs';
import { components, customColumns, loadInventory } from '../../state/inventory';
import { saveSettings, settings } from '../../state/settings';
import { toast } from '../../state/toasts';
import { settingsGroup, settingsOpen, type SettingsSection } from '../../state/ui';
import { INTERFACE_SIZES, saveWindowSettings } from '../../state/window';
import { restoredFrom } from '../backups/BackupsView';
import { bulkDone } from '../inventory/actions';
import { errorMessage } from '../inventory/labels';
import { appVersion, syncStatus } from '../shell/StatusBar';
import { readAppVersion } from '../shell/update';
import { About } from './About';
import { ThemePicker } from './ThemePicker';

const SECTIONS: Array<{ id: SettingsSection; icon: string }> = [
  { id: 'appearance', icon: 'palette' },
  { id: 'parts', icon: 'inventory' },
  { id: 'backups', icon: 'backup' },
  { id: 'drive', icon: 'cloud' },
  { id: 'extension', icon: 'link' },
  { id: 'about', icon: 'info' },
];

/** A name, so it is the same in every language. */
const AUTHOR = 'bugra';

function Group({ id, title, hint, children }: { id: string; title: string; hint?: string; children: ComponentChildren }) {
  return (
    <div class="settings-group" data-group={id}>
      <h3>{title}</h3>
      {hint ? <p class="muted settings-note">{hint}</p> : null}
      {children}
    </div>
  );
}

/** A field that goes away (another section, or the settings close) takes its error along: a notice says what stayed. */
function useKeptNotice(label: string, value: string, invalid: boolean) {
  const last = useRef({ label, value, invalid });
  last.current = { label, value, invalid };
  useEffect(() => () => {
    const field = last.current;
    if (field.invalid) toast(t('settings.kept', { label: field.label, value: field.value }), { tone: 'warn' });
  }, []);
}

/** A whole-number setting saved on blur or Enter, with the range the Rust side enforces. */
function NumberSetting({ label, value, min, max, onSave, hint }: { label: string; value: number; min: number; max: number; onSave: (n: number) => void; hint?: string }) {
  const [text, setText] = useState(String(value));
  const [error, setError] = useState<string | null>(null);
  // Before the next key: an effect after drawing would put the old text over what is typed by then.
  useLayoutEffect(() => setText(String(value)), [value]);
  const n = parseUserQuantity(text, locale.value);
  const invalid = n === null || n < min || n > max;
  useKeptNotice(label, formatNumber(value), invalid);
  const commit = () => {
    if (invalid) {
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

/** The name of the Drive files, saved like a number. */
function BaseNameSetting({ value, onSave }: { value: string; onSave: (name: string) => Promise<void> }) {
  const [text, setText] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const label = t('settings.drive.baseName');
  useLayoutEffect(() => setText(value), [value]);
  useKeptNotice(label, value, !text.trim());
  const commit = async (e: Event) => {
    const name = (e.currentTarget as HTMLInputElement).value.trim();
    if (!name) {
      setError(t('settings.drive.errBaseName', { name: value }));
      return;
    }
    if (name !== value) await onSave(name);
    // The core replaces characters that a file name cannot have.
    setText(settings.value?.drive_base_name ?? '');
  };
  return (
    <TextField label={label} value={text} onValue={(v) => { setText(v); setError(null); }} error={error} mono fieldClass="field-narrow"
      hint={t('settings.drive.baseNameHint', { name: text.trim() || value })}
      onBlur={(e) => void commit(e)} onKeyDown={(e) => { if (e.key === 'Enter') void commit(e); }} />
  );
}

export function SettingsDialog() {
  const s = settings.value;
  const [syncing, setSyncing] = useState(false);
  const [extension, setExtension] = useState<string | null>(null);
  useEffect(() => {
    api.extensionFolder().then(setExtension, () => {});
    void readAppVersion().then((v) => { if (v) appVersion.value = v; });
  }, []);
  const close = () => {
    // A field keeps what was typed when it is left; closing leaves it too.
    (document.activeElement as HTMLElement | null)?.blur();
    settingsOpen.value = null;
  };
  const box = useModal(close, { initialFocus: '.settings-nav [aria-current]' });
  const title = useId();
  const section = settingsOpen.value ?? 'appearance';
  useLayoutEffect(() => {
    if (settingsGroup.value) box.current?.querySelector(`[data-group="${settingsGroup.value}"]`)?.scrollIntoView();
    settingsGroup.value = null;
  }, []);
  if (!s) return null;

  const failed = (e: unknown) => toast(errorMessage(e), { tone: 'warn' });
  const saveWindow = (patch: Partial<AppSettings>) => void saveWindowSettings(patch).catch(failed);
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
    <div class="bg-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && e.detail < 2) close(); }}>
      <div ref={box} class="settings" role="dialog" aria-modal="true" aria-labelledby={title}>
        <nav class="settings-nav" aria-labelledby={title}>
          <h2 id={title}>{t('nav.settings')}</h2>
          {SECTIONS.map((x) => (
            <button type="button" key={x.id} class="settings-tab" data-section={x.id} aria-current={section === x.id ? 'page' : undefined} onClick={() => { settingsOpen.value = x.id; }}>
              <Icon name={x.icon} size={17} />
              <span>{t(`settings.${x.id}.title`)}</span>
            </button>
          ))}
          <p class="settings-app muted">{t('app.name')} {appVersion.value ? <span class="mono">v{appVersion.value}</span> : null}</p>
        </nav>
        <section class="settings-section" aria-labelledby={`settings-${section}`}>
          <header class="settings-head">
            <div>
              <h2 id={`settings-${section}`}>{t(`settings.${section}.title`)}</h2>
              <p class="muted">{t(`settings.${section}.hint`)}</p>
            </div>
            {section === 'about' ? <span class="settings-author" translate={false} dir="ltr">{AUTHOR}</span> : null}
          </header>
          {/* The key makes a new box for each section, so each opens at its top. */}
          <div class="settings-main" key={section}>
            {section === 'appearance' ? (
              <>
                <Group id="theme" title={t('settings.theme.label')}><ThemePicker /></Group>
                <Group id="window" title={t('settings.window.title')}>
                  <div class="bg-field">
                    <span class="bg-field-label" id={`${title}-size`}>{t('settings.window.size')}</span>
                    <div class="segmented" role="group" aria-labelledby={`${title}-size`}>
                      {INTERFACE_SIZES.map((n) => (
                        <button type="button" key={n} aria-pressed={s.interface_size === n} onClick={() => saveWindow({ interface_size: n })}>{t('settings.window.percent', { n })}</button>
                      ))}
                    </div>
                  </div>
                  <Switch label={t('settings.window.ownBar')} checked={s.own_title_bar} onChange={(on) => saveWindow({ own_title_bar: on })} hint={t('settings.window.ownBarHint')} />
                  <Switch label={t('settings.window.fill')} checked={s.fill_screen} onChange={(on) => save({ fill_screen: on })} hint={t('settings.window.fillHint')} />
                </Group>
                <Group id="language" title={t('settings.language.label')}>
                  <Select label={t('settings.language.label')} value={current} onValue={(v) => save({ language: v })}
                    options={[
                      ...LOCALES.map((l) => ({ value: l.code, label: l.reviewed ? l.nativeName : `${l.nativeName} (${t('settings.language.unreviewed')})` })),
                      ...(import.meta.env.DEV ? [{ value: PSEUDO_LOCALE, label: 'Pseudo (en-XA)' }] : []),
                    ]} />
                  {langInfo && !langInfo.reviewed ? <Note icon="globe">{t('settings.language.unreviewedNote')}</Note> : null}
                </Group>
                <Group id="columns" title={t('settings.columns.title')} hint={t('settings.columns.hint')}>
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
                </Group>
              </>
            ) : null}
            {section === 'parts' ? (
              <>
              <NumberSetting label={t('settings.parts.defaultQuantity')} value={s.default_quantity} min={0} max={999_999} onSave={(n) => save({ default_quantity: n })} />
              <NumberSetting label={t('settings.parts.lowStock')} value={s.low_stock_threshold} min={0} max={999_999} onSave={(n) => save({ low_stock_threshold: n })} hint={t('settings.parts.lowStockHint')} />
              <Select label={t('settings.parts.formMode')} value={s.form_mode} onValue={(v) => save({ form_mode: v as AppSettings['form_mode'] })}
                options={[{ value: 'simple', label: t('edit.simple') }, { value: 'detailed', label: t('edit.detailed') }]} />
              <Select label={t('settings.parts.storagePlace')} value={s.show_storage_place} onValue={(v) => save({ show_storage_place: v as AppSettings['show_storage_place'] })}
                hint={t('settings.parts.storagePlaceHint')}
                options={[{ value: 'auto', label: t('settings.parts.placeAuto') }, { value: 'show', label: t('settings.parts.placeShow') }, { value: 'hide', label: t('settings.parts.placeHide') }]} />
              </>
            ) : null}
            {section === 'backups' ? (
              <>
              <NumberSetting label={t('settings.backups.interval')} value={s.backup_interval_minutes} min={0} max={1440} onSave={(n) => save({ backup_interval_minutes: n })} hint={t('settings.backups.intervalHint')} />
              <NumberSetting label={t('settings.backups.retention')} value={s.backup_retention} min={1} max={500} onSave={(n) => save({ backup_retention: n })} hint={t('settings.backups.retentionHint')} />
              <div class="inline-actions">
                <Button icon="folder" onClick={() => void api.openFolder('data').catch((e) => toast(errorMessage(e), { tone: 'warn' }))}>{t('settings.backups.openData')}</Button>
              </div>
                <Group id="export" title={t('settings.export.title')}>
                  <div class="folder-row">
                    <span class={s.export_folder ? 'mono truncate' : 'muted'}>{s.export_folder ?? t('settings.export.none')}</span>
                    <Button size="sm" icon="folder" onClick={() => void pick('export')}>{t('settings.choose')}</Button>
                    {s.export_folder ? <Button size="sm" variant="quiet" onClick={() => save({ export_folder: null })}>{t('settings.clear')}</Button> : null}
                  </div>
                  <Switch label={t('settings.export.signature')} checked={s.pdf_signature} onChange={(on) => save({ pdf_signature: on })} hint={t('settings.export.signatureHint')} />
                </Group>
              </>
            ) : null}
            {section === 'drive' ? (
              <>
              <Switch label={t('settings.drive.enable')} checked={s.drive_enabled} onChange={(on) => void saveDrive({ drive_enabled: on })} disabled={!s.drive_folder && !s.drive_enabled}
                hint={!s.drive_folder ? t('settings.drive.needFolder') : undefined} />
              <div class="folder-row">
                <span class={s.drive_folder ? 'mono truncate' : 'muted'}>{s.drive_folder ?? t('settings.drive.noFolder')}</span>
                <Button size="sm" icon="folder" onClick={() => void pick('drive')}>{t('settings.choose')}</Button>
                {s.drive_folder ? <Button size="sm" variant="quiet" onClick={() => void saveDrive({ drive_folder: null, drive_enabled: false })}>{t('settings.clear')}</Button> : null}
              </div>
              <BaseNameSetting value={s.drive_base_name} onSave={(name) => saveDrive({ drive_base_name: name })} />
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
              </>
            ) : null}
            {section === 'extension' ? (
              <>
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
              </>
            ) : null}
            {section === 'about' ? <About /> : null}
          </div>
          <footer class="settings-foot">
            <span class="muted">{t('settings.saved')}</span>
            <Button variant="primary" onClick={close}>{t('settings.done')}</Button>
          </footer>
        </section>
      </div>
    </div>
  );
}
