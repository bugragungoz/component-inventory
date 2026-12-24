import { describe, expect, it } from 'vitest';
import { noteBlocks } from './ReleaseNotes';

describe('release notes', () => {
  it('reads headings, lists with wrapped lines and paragraphs', () => {
    expect(noteBlocks('## 1.0.0-beta.9\n\nFirst line\nsecond line.\n\n### Added\n\n- **33 themes** in\n  Settings.\n- Search\n')).toEqual([
      { kind: 'version', text: '1.0.0-beta.9' },
      { kind: 'text', text: 'First line second line.' },
      { kind: 'heading', text: 'Added' },
      { kind: 'item', text: '33 themes in Settings.' },
      { kind: 'item', text: 'Search' },
    ]);
  });

  it('keeps the words of a link and leaves its address and pictures out', () => {
    expect(noteBlocks('See [the guide](https://example.com/x) ![shot](https://example.com/p.png)')).toEqual([{ kind: 'text', text: 'See the guide shot' }]);
  });

  it('leaves markup as plain words', () => {
    expect(noteBlocks('<img src=x onerror=alert(1)>')[0]!.text).toBe('<img src=x onerror=alert(1)>');
  });
});
