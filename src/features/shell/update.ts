/**
 * Updating from inside the app (docs/design/desktop-ui/updates.md). At the start the app only asks; the
 * answer stands beside the version in the status bar. Loading and installing wait for a click.
 */
import { signal } from '@preact/signals';
import { getVersion } from '@tauri-apps/api/app';
import { api } from '../../api/commands';
import { onUpdateProgress } from '../../api/events';
import { toAppError } from '../../api/invoke';
import type { UpdateCheck, UpdateProgress } from '../../api/types';
import { flushAll } from '../../state/autosave';
import { has, t } from '../../i18n';
import { settings } from '../../state/settings';
import { toast } from '../../state/toasts';
import { settingsOpen } from '../../state/ui';
import { mayLeave } from '../../state/unsaved';
import { appVersion } from './StatusBar';

export type UpdateStep = 'none' | 'asking' | 'current' | 'available' | 'loading' | 'ready' | 'installing' | 'error';

export interface UpdateState {
  step: UpdateStep;
  found: UpdateCheck | null;
  askedAt: Date | null;
  progress: UpdateProgress | null;
  /** The code of what went wrong (`update.errors.*`). */
  problem: string | null;
}

export const update = signal<UpdateState>({ step: 'none', found: null, askedAt: null, progress: null, problem: null });
const set = (patch: Partial<UpdateState>) => { update.value = { ...update.value, ...patch }; };

export async function readAppVersion(): Promise<string | null> {
  try {
    const v = await getVersion();
    return /^\d+\.\d+\.\d+/.test(v) ? v : null;
  } catch {
    return null;
  }
}

/** Without a click a failed question stays silent. */
export async function checkForUpdate(manual = false): Promise<void> {
  const version = await readAppVersion();
  if (version) appVersion.value = version;
  if (!version || (!manual && settings.value && !settings.value.update_check)) return;
  // An update on its way is not asked about again.
  if (['asking', 'loading', 'ready', 'installing'].includes(update.value.step)) return;
  const before = update.value;
  set({ step: 'asking', problem: null });
  const found = await api.checkUpdate(manual).catch(() => null);
  if (found?.status === 'available' && found.latest) set({ step: 'available', found, askedAt: new Date() });
  else if (found?.status === 'current') set({ step: 'current', found, askedAt: new Date() });
  else if (manual) set({ step: 'error', problem: 'network' });
  else update.value = before;
}

export async function loadUpdate(): Promise<void> {
  if (update.value.step === 'loading') return;
  set({ step: 'loading', problem: null, progress: { done: 0, total: update.value.found?.file?.size ?? 0 } });
  const stop = await onUpdateProgress((progress) => set({ progress }));
  try {
    await api.downloadUpdate();
    set({ step: 'ready' });
  } catch (e) {
    const { code } = toAppError(e);
    set(code === 'cancelled' ? { step: 'available' } : { step: 'error', problem: code });
  } finally {
    stop();
  }
}

export const cancelUpdate = () => api.cancelUpdate().catch(() => null);

/** The app closes, and the new version opens in its place. What is being typed is saved first. */
export async function installUpdate(): Promise<void> {
  if (!(await mayLeave())) return;
  set({ step: 'installing', problem: null });
  try {
    await flushAll();
    await api.installUpdate();
  } catch (e) {
    set({ step: 'error', problem: toAppError(e).code });
  }
}

/** After an update that was not installed, the version from before opens again and says so, once. */
export async function tellFailedUpdate(): Promise<void> {
  const failure = await api.takeUpdateFailure().catch(() => null);
  if (!failure) return;
  const key = `update.errors.${failure.code}`;
  toast(t('update.notInstalled', { version: failure.version, reason: t(has(key) ? key : 'update.errors.other') }), {
    tone: 'warn', actionLabel: t('settings.about.title'), onAction: () => { settingsOpen.value = 'about'; },
  });
}

/** After an error: again from where it can go on. */
export async function tryUpdateAgain(): Promise<void> {
  if (update.value.found?.status === 'available' && update.value.found.file) await loadUpdate();
  else await checkForUpdate(true);
}
