/** Events the shell sends: a deep link is waiting, the Drive snapshot ran, a backup was made or failed, the window closes. */
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { toAppError, type AppError } from './invoke';
import type { BackupEntry, SyncStatus, UpdateProgress, WindowState } from './types';

async function safeListen<T>(name: string, cb: (payload: T) => void): Promise<UnlistenFn> {
  try {
    return await listen<T>(name, (e) => cb(e.payload));
  } catch {
    return () => {};
  }
}

export const onDeepLinkPending = (cb: () => void) => safeListen<null>('deep-link-pending', () => cb());
export const onSyncStatus = (cb: (s: SyncStatus) => void) => safeListen<SyncStatus>('sync-status', cb);
export const onBackupCreated = (cb: (b: BackupEntry) => void) => safeListen<BackupEntry>('backup-created', cb);
export const onBackupFailed = (cb: (e: AppError) => void) => safeListen<unknown>('backup-failed', (e) => cb(toAppError(e)));
export const onWindowState = (cb: (s: WindowState) => void) => safeListen<WindowState>('window-state', cb);
export const onUpdateProgress = (cb: (p: UpdateProgress) => void) => safeListen<UpdateProgress>('update-progress', cb);

/** Runs `before` when the owner closes the window; the window closes unless it answers no. An error in it does not hold the window. */
export async function onWindowClosing(before: () => Promise<boolean>): Promise<UnlistenFn> {
  try {
    return await getCurrentWindow().onCloseRequested(async (e) => { if (!(await before().catch(() => true))) e.preventDefault(); });
  } catch {
    return () => {};
  }
}
