/** The few parts of the browser's extension interface that are used here. */
export interface Changes { [key: string]: { newValue?: unknown } }
export interface Browser {
  i18n?: { getMessage(key: string, substitutions?: string[]): string };
  runtime?: { id?: string; getManifest(): { version: string; version_name?: string } };
  storage?: {
    local: { get(key: string): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void> };
    onChanged: { addListener(cb: (changes: Changes, area: string) => void): void };
  };
}

declare const chrome: Browser | undefined;

/** Null outside an extension (unit tests). */
export const browser: Browser | null = typeof chrome === 'undefined' ? null : chrome;

/** False in a page that was open while the extension was updated, reloaded or removed: its switches reach it no more. */
export const alive = (): boolean => !browser || !!browser.runtime?.id;
