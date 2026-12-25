/** The signs that shortcuts use, by the place of their key. Letters are KeyA to KeyZ. */
const SIGNS: Record<string, string> = { Comma: ',', Minus: '-', Equal: '=', Digit0: '0' };

/**
 * A pressed key as the shortcut lists write it: "Ctrl+k", "F11". What the key types counts, so that
 * every Latin layout has its own places. A layout that types no Latin letters (Russian, Arabic) has no
 * k at all; there the place of the key counts. The same holds for the ı of a Turkish keyboard, whose
 * key says I. Other letters that take the place of a sign (ß, ö) are not that sign.
 */
export function shortcutKey(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey'>): string {
  let key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (!e.ctrlKey && !e.metaKey) return key;
  if (/^[^\x20-\x7e]$/.test(key)) {
    const letter = /^Key([A-Z])$/.exec(e.code)?.[1]?.toLowerCase();
    key = letter ?? (/\p{Script=Latin}/u.test(key) ? key : SIGNS[e.code] ?? key);
  }
  return `Ctrl+${key}`;
}
