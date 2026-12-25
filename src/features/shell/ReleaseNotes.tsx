/** The few forms that CHANGELOG.md uses, as text: headings, lists and paragraphs. Nothing in it can become a link or a picture. */
import type { ComponentChildren } from 'preact';

export interface NoteBlock {
  kind: 'version' | 'heading' | 'item' | 'text';
  text: string;
}

const plain = (s: string) => s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`/g, '').trim();

export function noteBlocks(markdown: string): NoteBlock[] {
  const out: NoteBlock[] = [];
  let open = false;
  for (const line of markdown.split(/\r?\n/)) {
    const text = line.trim();
    const item = /^[-*]\s+(.*)$/.exec(text);
    const heading = /^(#{1,6})\s+(.*)$/.exec(text);
    if (!text) open = false;
    else if (heading) {
      out.push({ kind: heading[1]!.length <= 2 ? 'version' : 'heading', text: plain(heading[2]!) });
      open = false;
    } else if (item) {
      out.push({ kind: 'item', text: item[1]! });
      open = true;
    } else if (open) {
      const last = out[out.length - 1]!;
      last.text = `${last.text} ${text}`;
    } else {
      out.push({ kind: 'text', text });
      open = true;
    }
  }
  return out.map((b) => ({ ...b, text: plain(b.text) }));
}

export function ReleaseNotes({ text }: { text: string }) {
  const out: ComponentChildren[] = [];
  let items: string[] = [];
  const endList = () => {
    if (items.length) out.push(<ul key={out.length}>{items.map((x, i) => <li key={i}>{x}</li>)}</ul>);
    items = [];
  };
  for (const b of noteBlocks(text)) {
    if (b.kind === 'item') {
      items.push(b.text);
      continue;
    }
    endList();
    out.push(b.kind === 'version' ? <h4 key={out.length}>{b.text}</h4> : b.kind === 'heading' ? <h5 key={out.length}>{b.text}</h5> : <p key={out.length}>{b.text}</p>);
  }
  endList();
  // Scrolls by itself, so the keyboard needs to reach it. The notes are written in English.
  return <div class="release-notes" tabIndex={0} lang="en" dir="ltr">{out}</div>;
}
