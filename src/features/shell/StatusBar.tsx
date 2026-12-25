import { signal } from '@preact/signals';
import type { BackupEntry, SyncStatus } from '../../api/types';
import { Icon } from '../../components/Icon';
import { formatNumber, formatTime, parseDbDate, parseLocalDate, t } from '../../i18n';
import { stats } from '../../state/inventory';
import { settingsOpen, view } from '../../state/ui';
import { update } from './update';

export const syncStatus = signal<SyncStatus | null>(null);
export const lastBackup = signal<BackupEntry | null>(null);
/** The last automatic backup failed and none was made since. */
export const backupFailed = signal(false);
export const appVersion = signal<string>('');

/** Counts on the left; the last backup and the Drive sync (with its error) on the right. */
export function StatusBar() {
  const s = stats.value;
  const sync = syncStatus.value;
  const newer = update.value.found?.status === 'available' ? update.value.found.latest : null;
  const syncText = !sync || sync.state === 'off'
    ? t('status.syncOff')
    : sync.state === 'error'
      ? t('status.syncError', { error: sync.last_error ?? '' })
      : sync.state === 'pending' || sync.state === 'other'
        ? t(sync.state === 'other' ? 'status.syncOther' : 'status.syncPending')
        : sync.last_sync_at
          // "Drive synced -" read as if a copy had been written when none was yet.
          ? t('status.synced', { time: formatTime(parseDbDate(sync.last_sync_at)) })
          : t('status.syncOn');
  return (
    <footer class="statusbar">
      <span class="num">{t('status.parts', { count: s.parts })}</span>
      <span class="sep" aria-hidden="true" />
      <span class="num status-pieces">{t('status.pieces', { count: s.pieces })}</span>
      {s.low > 0 ? (
        <>
          <span class="sep" aria-hidden="true" />
          <span class="tone-warn status-low"><Icon name="alert" size={14} /> {t('status.lowStock', { count: s.low })}</span>
        </>
      ) : null}
      <span class="statusbar-gap" />
      {backupFailed.value ? (
        <button type="button" class="status-item tone-warn" onClick={() => { view.value = 'backups'; }}>
          <Icon name="alert" size={14} /> {t('status.backupFailed')}
        </button>
      ) : lastBackup.value ? (
        <button type="button" class="status-item" onClick={() => { view.value = 'backups'; }}>
          <Icon name="backup" size={14} /> {t('status.lastBackup', { time: formatTime(parseLocalDate(lastBackup.value.created_at)) })}
        </button>
      ) : null}
      <button type="button" class={`status-item status-sync sync-${sync?.state ?? 'off'}`} onClick={() => { settingsOpen.value = 'drive'; }} title={[syncText, sync?.folder].filter(Boolean).join('\n')}>
        <Icon name={sync?.state === 'error' || sync?.state === 'other' ? 'alert' : sync?.state === 'ok' ? 'cloudCheck' : sync?.state === 'pending' ? 'cloud' : 'cloudOff'} size={14} />
        <span class="status-sync-text">{syncText}</span>
      </button>
      {appVersion.value ? <span class="status-version mono">v{appVersion.value}</span> : null}
      {newer ? (
        <button type="button" class="status-item status-update" onClick={() => { settingsOpen.value = 'about'; }}>{t('status.newer', { version: newer })}</button>
      ) : null}
      <span class="sr-only">{formatNumber(s.parts)}</span>
    </footer>
  );
}
