import { describe, expect, it } from 'vitest';
import { shortcutKey } from './shortcutKey';

const ctrl = (key: string, code: string) => shortcutKey({ key, code, ctrlKey: true, metaKey: false });

describe('shortcutKey', () => {
  it('takes what the key types, wherever the key is', () => {
    expect(ctrl('k', 'KeyK')).toBe('Ctrl+k');
    expect(ctrl('Z', 'KeyZ')).toBe('Ctrl+z');
    // German: z and y have changed places. Turkish: the comma is elsewhere, i is beside the Enter key.
    expect(ctrl('z', 'KeyY')).toBe('Ctrl+z');
    expect(ctrl('y', 'KeyZ')).toBe('Ctrl+y');
    expect(ctrl(',', 'Backslash')).toBe('Ctrl+,');
    expect(ctrl('i', 'Quote')).toBe('Ctrl+i');
    expect(ctrl('F11', 'F11')).toBe('Ctrl+F11');
  });

  it('goes by the place of the key where the layout has no Latin letters', () => {
    const typed: Array<[string, string, string]> = [
      ['л', 'KeyK', 'k'], ['Л', 'KeyK', 'k'], ['б', 'Comma', ','], ['а', 'KeyF', 'f'], ['я', 'KeyZ', 'z'], ['т', 'KeyN', 'n'],
      ['ن', 'KeyK', 'k'], ['و', 'Comma', ','], ['ئ', 'KeyZ', 'z'], ['٠', 'Digit0', '0'],
    ];
    for (const [key, code, is] of typed) expect(ctrl(key, code)).toBe(`Ctrl+${is}`);
  });

  it('knows the I key of a Turkish keyboard, and takes no letter for a sign', () => {
    expect(ctrl('ı', 'KeyI')).toBe('Ctrl+i');
    expect(ctrl('ö', 'Comma')).toBe('Ctrl+ö');
    expect(ctrl('ß', 'Minus')).toBe('Ctrl+ß');
    expect(ctrl('х', 'BracketLeft')).toBe('Ctrl+х');
  });

  it('leaves a key without Ctrl alone', () => {
    expect(shortcutKey({ key: 'л', code: 'KeyK', ctrlKey: false, metaKey: false })).toBe('л');
  });
});
