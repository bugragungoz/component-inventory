/** Where the panel shows: a switch for everything and one for each shop, set in the menu of the extension. */
import { detectShop } from '@cinv/core';
import { browser } from './chrome';

export interface Switches {
  on: boolean;
  /** The shops that are switched off, by id. */
  off: string[];
}

const KEY = 'switches';

/** What is stored; anything unreadable counts as switched on, as after the installation. */
export function readSwitches(stored: unknown): Switches {
  const s = (typeof stored === 'object' && stored !== null ? stored : {}) as Partial<Record<keyof Switches, unknown>>;
  return { on: s.on !== false, off: Array.isArray(s.off) ? s.off.filter((x): x is string => typeof x === 'string') : [] };
}

export function shownOn(s: Switches, hostname: string): boolean {
  const shop = detectShop(hostname);
  return s.on && shop !== null && !s.off.includes(shop.id);
}

export async function loadSwitches(): Promise<Switches> {
  try {
    return readSwitches((await browser?.storage?.local.get(KEY))?.[KEY]);
  } catch {
    return readSwitches(null);
  }
}

export async function saveSwitches(s: Switches): Promise<void> {
  await browser?.storage?.local.set({ [KEY]: s });
}

export function onSwitches(cb: (s: Switches) => void): void {
  browser?.storage?.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY]) cb(readSwitches(changes[KEY].newValue));
  });
}
