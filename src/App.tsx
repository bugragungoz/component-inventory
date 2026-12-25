import { batch } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import { api } from './api/commands';
import { onBackupCreated, onBackupFailed, onDeepLinkPending, onSyncStatus, onWindowClosing, onWindowState } from './api/events';
import type { StartupStatus } from './api/types';
import { ConfirmHost } from './components/ConfirmHost';
import { Snackbars } from './components/Snackbars';
import { Spinner } from './components/Misc';
import { BackupsView } from './features/backups/BackupsView';
import { ImportView } from './features/import/ImportView';
import { openDeepLinks } from './features/import/sources';
import { InventoryView } from './features/inventory/InventoryView';
import { errorMessage } from './features/inventory/labels';
import { DialogsHost } from './features/inventory/DialogsHost';
import { ProjectsView } from './features/projects/ProjectsView';
import { SettingsDialog } from './features/settings/SettingsDialog';
import { CommandSearch } from './features/shell/CommandSearch';
import { TitleBar } from './features/shell/TitleBar';
import { Sidebar } from './features/shell/Sidebar';
import { StartupError } from './features/shell/StartupError';
import { StatusBar, appVersion, backupFailed, lastBackup, syncStatus } from './features/shell/StatusBar';
import { useShortcuts } from './features/shell/shortcuts';
import { checkForUpdate, readAppVersion, tellFailedUpdate, update } from './features/shell/update';
import { setLocale, systemLocale, t } from './i18n';
import { flushAll } from './state/autosave';
import { loadInventory, sort } from './state/inventory';
import { importLegacySettingsOnce, loadSettings } from './state/settings';
import { toast } from './state/toasts';
import { commandsOpen, settingsOpen, view } from './state/ui';
import { leaveField, mayLeave, unsavedWork } from './state/unsaved';
import { windowState } from './state/window';

type Phase = { kind: 'loading' } | { kind: 'failed'; status: StartupStatus } | { kind: 'ready' };

/** The title bar is there from the start: also while the inventory loads, or when it cannot be opened. */
function useWindowState(): void {
  useEffect(() => {
    const stop = onWindowState((s) => { windowState.value = s; });
    api.windowState().then((s) => { if (s) windowState.value = s; }, () => {});
    return () => void stop.then((f) => f());
  }, []);
}

/** Every way of closing the window ends here: saves what saves itself, and asks once about the rest. */
async function closing(): Promise<boolean> {
  leaveField();
  // "Close and update" has asked already.
  const asks = update.value.step !== 'installing' && unsavedWork().length > 0;
  void api.closingHeard(asks).catch(() => {});
  if (asks && !(await mayLeave())) return false;
  await flushAll();
  return true;
}

export function App() {
  useWindowState();
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  useShortcuts();

  useEffect(() => {
    setLocale(systemLocale());
    let cancelled = false;
    const unlisten: Array<() => void> = [];
    (async () => {
      const status = await api.startupStatus().catch(() => ({ ok: true, error: null, data_dir: '', backups: [] }) as StartupStatus);
      if (!status.ok) {
        setPhase({ kind: 'failed', status });
        return;
      }
      const saved = await loadSettings();
      await importLegacySettingsOnce();
      // The table's sort is saved on every click; it was never read back, so each start sorted by
      // part code again.
      if (saved.table_sort?.column) sort.value = saved.table_sort;
      await loadInventory();
      if (cancelled) return;
      setPhase({ kind: 'ready' });
      // First of all: from here on something can be typed.
      unlisten.push(await onWindowClosing(closing));
      void readAppVersion().then((v) => { if (v) appVersion.value = v; });
      const info = await api.appInfo();
      if (info.migration && info.migration.from_version < info.migration.to_version) {
        toast(t('startup.migrated'), { tone: 'ok', duration: 12000, actionLabel: t('startup.migratedAction'), onAction: () => { view.value = 'backups'; } });
      }
      syncStatus.value = await api.syncStatus().catch(() => null);
      unlisten.push(await onSyncStatus((s) => { syncStatus.value = s; }));
      unlisten.push(await onBackupCreated((b) => { batch(() => { lastBackup.value = b; backupFailed.value = false; }); }));
      unlisten.push(await onBackupFailed((e) => {
        backupFailed.value = true;
        toast(t('backups.failed', { error: errorMessage(e) }), { tone: 'warn' });
      }));
      unlisten.push(await onDeepLinkPending(() => { void openDeepLinks(); }));
      void openDeepLinks();
      void tellFailedUpdate();
      setTimeout(() => void checkForUpdate(), 4000);
    })().catch((e: unknown) => {
      setPhase({ kind: 'failed', status: { ok: false, error: { code: 'startup', detail: String((e as Error)?.message ?? e) }, data_dir: '', backups: [] } });
    });
    return () => {
      cancelled = true;
      unlisten.forEach((u) => u());
    };
  }, []);

  if (phase.kind === 'failed') return <div class="app is-plain"><TitleBar ready={false} /><div class="main"><StartupError status={phase.status} /></div></div>;
  if (phase.kind === 'loading') {
    return (
      <div class="app is-plain">
        <TitleBar ready={false} />
        <div class="boot" aria-busy="true"><Spinner label={t('common.loading')} /></div>
      </div>
    );
  }
  return (
    <div class={view.value === 'inventory' ? 'app' : 'app is-plain'}>
      <a class="skip-link" href="#main">
        {t('app.skip')}
      </a>
      <TitleBar />
      {view.value === 'inventory' ? <Sidebar /> : null}
      <main class="main" id="main" tabIndex={-1}>
        {view.value === 'inventory' ? <InventoryView /> : null}
        {view.value === 'projects' ? <ProjectsView /> : null}
        {view.value === 'import' ? <ImportView /> : null}
        {view.value === 'backups' ? <BackupsView /> : null}
      </main>
      <StatusBar />
      {settingsOpen.value ? <SettingsDialog /> : null}
      <DialogsHost />
      {commandsOpen.value ? <CommandSearch /> : null}
      <ConfirmHost />
      <Snackbars />
    </div>
  );
}
