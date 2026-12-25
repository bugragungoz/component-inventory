/** What the window does at the moment, and the actions of its title bar. */
import { signal } from '@preact/signals';
import { api } from '../api/commands';
import type { AppSettings, WindowState } from '../api/types';
import { saveSettings, settings } from './settings';

export const windowState = signal<WindowState>({ maximized: false, fullscreen: false, focused: true });

/** The sizes the settings accept, in percent (`INTERFACE_SIZES` in the core). */
export const INTERFACE_SIZES = [90, 100, 110, 125, 150];

export const toggleFullscreen = () => api.toggleFullscreen().catch(() => null);

/** A setting that changes the window shows at once. */
export async function saveWindowSettings(patch: Partial<AppSettings>): Promise<void> {
  await saveSettings(patch);
  await api.applyWindowSettings();
}

/** One step larger or smaller; 0 goes back to 100 %. */
export async function stepInterfaceSize(step: 1 | -1 | 0): Promise<void> {
  const now = settings.value?.interface_size;
  if (now === undefined) return;
  const next = step === 0 ? 100 : INTERFACE_SIZES[INTERFACE_SIZES.indexOf(now) + step];
  if (next !== undefined && next !== now) await saveWindowSettings({ interface_size: next });
}
